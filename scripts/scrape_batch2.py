#!/usr/bin/env python3
"""
Batch 2 supplier catalog scraper for JOE Store staging (`scraped_products`).
Scrapes full product details, ALL gallery images, categories, brands, features,
specifications, and variants from:
  1. Amazon.eg (`amazon_eg`):
       - Search: HainoTeko Germany, VIDVIE, Plokama
       - Brand Store ASINs collected from HollyView (and non-blocked Infinix store pages)
       (Note: Any URL blocked by Amazon anti-bot verification is never bypassed and reported.)
  2. Eloroby (`eloroby`):
       - https://www.eloroby.com/brand/wo-gudhu (W&O brand)
  3. Etisal Store (`etisal`):
       - https://etisalstore.com/ar (all subcategories & products under:
         mobiles, mobile-accessories, audio-products, smart-home, wearables-products-4, car-accessories)

Never touches live `products` table; outputs structured JSON to `data/scraped_catalog/`.
"""

import argparse
import html as html_lib
import json
import os
import random
import re
import sys
import time
from concurrent.futures import ThreadPoolExecutor, as_completed
from urllib.parse import urljoin, urlparse

import requests
from bs4 import BeautifulSoup

# Ensure sibling helpers from scrape_suppliers.py can be imported cleanly
SCRIPT_DIR = os.path.dirname(os.path.abspath(__file__))
if SCRIPT_DIR not in sys.path:
    sys.path.insert(0, SCRIPT_DIR)

from scrape_suppliers import (  # noqa: E402
    OUT_DIR,
    clean_text,
    dedupe_urls,
    detect_brand as base_detect_brand,
    fetch_with_retry,
    make_id,
    parse_html_bullets_and_specs,
)

if hasattr(sys.stdout, "reconfigure"):
    sys.stdout.reconfigure(encoding="utf-8", errors="replace")

BROWSER_HEADERS = {
    "User-Agent": (
        "Mozilla/5.0 (Windows NT 10.0; Win64; x64) AppleWebKit/537.36 "
        "(KHTML, like Gecko) Chrome/131.0.0.0 Safari/537.36"
    ),
    "Accept": "text/html,application/xhtml+xml,application/xml;q=0.9,image/avif,image/webp,*/*;q=0.8",
    "Accept-Language": "en-US,en;q=0.9,ar-EG;q=0.8,ar;q=0.7",
    "Upgrade-Insecure-Requests": "1",
}

BATCH2_BRANDS = [
    "Haino Teko", "HainoTeko", "VIDVIE", "Vidvie", "PLOKAMA", "Plokama",
    "HollyView", "Hollyview", "Hollyland", "JOYROOM", "Joyroom",
    "Infinix", "W&O", "W&o", "RAVPower", "RavPower", "Anker", "Soundcore",
    "eufy", "Eufy", "AnkerWork", "UGREEN", "Ugreen", "AUKEY", "Aukey",
    "Remax", "CardoO", "Cardoo", "Cardo", "CMF by Nothing", "Nothing", "CMF",
    "Itel", "itel", "HMD", "Nokia", "Honor", "Huawei", "Samsung", "Apple",
    "Xiaomi", "Redmi", "OPPO", "Oppo", "Vivo", "Tecno", "Realme", "TCL",
    "Lenovo", "Amazfit", "Kospet", "Mibro", "Oraimo", "Baseus", "JBL",
    "SODO", "Sodo", "Telzeal", "Choetech", "NeePho", "Green Lion", "GREEN LION",
    "GREEN", "ONEMUST", "iQIBLA", "Scykei", "Kieslect", "Recci", "HOCO",
    "X-Scoot", "XSCOOT", "Earldom", "Lito", "DADU", "SENDEM",
]

AR_BRAND_NORMALIZE = {
    "انكر": "Anker",
    "أنكر": "Anker",
    "ساوند كور": "Soundcore",
    "ساوندكور": "Soundcore",
    "ساوند كور من انكر": "Soundcore",
    "انكر ورك": "AnkerWork",
    "يوفى": "eufy",
    "يوفي": "eufy",
    "يوفي من انكر": "eufy",
    "راف باور": "RAVPower",
    "رافي باور": "RAVPower",
    "أوكي": "AUKEY",
    "اوكي": "AUKEY",
    "يوجرين": "UGREEN",
    "يوجرين وصل حديثآ": "UGREEN",
    "ريماكس": "Remax",
    "أنفنيكس": "Infinix",
    "انفنيكس": "Infinix",
    "انفنكس": "Infinix",
    "هواوى": "Huawei",
    "هواوي": "Huawei",
    "هونر": "Honor",
    "ايتل": "Itel",
    "إيتل": "Itel",
    "ناثينج": "Nothing",
    "سى ام اف من ناثينج": "CMF by Nothing",
    "سي ام اف": "CMF by Nothing",
    "كاردو": "CardoO",
    "امازفت": "Amazfit",
    "أمازفيت": "Amazfit",
    "ميبرو": "Mibro",
    "كوسبت": "Kospet",
    "ابل": "Apple",
    "آبل": "Apple",
    "سامسونج": "Samsung",
    "شاومي": "Xiaomi",
    "شاومى": "Xiaomi",
    "اوبو": "OPPO",
    "أوبو": "OPPO",
    "فيفو": "Vivo",
    "تكنو": "Tecno",
    "نوكيا": "Nokia",
    "لينوفو": "Lenovo",
    "اتش ام دي": "HMD",
    "اتش ام دى": "HMD",
    "تى سى ال": "TCL",
    "تي سي ال": "TCL",
    "فيدفي": "VIDVIE",
    "بلوكاما": "Plokama",
    "هولي فيو": "HollyView",
    "هولي لاند": "Hollyland",
    "hollyand": "Hollyland",
    "جوي روم": "JOYROOM",
    "هاينو تيكو": "Haino Teko",
    "شوتيك": "Choetech",
    "شويتك": "Choetech",
    "سودو": "SODO",
    "تيلزيل": "Telzeal",
    "نيفو": "NeePho",
    "نييفو": "NeePho",
    "جرين ليون": "Green Lion",
    "ون ماست": "ONEMUST",
    "اي قبلة": "iQIBLA",
    "أي قبلة": "iQIBLA",
    "ايرلدوم": "Earldom",
    "إيرلدوم": "Earldom",
    "اكس سكوت": "X-Scoot",
    "بايسوس": "Baseus",
    "بيسوس": "Baseus",
    "هوكو": "HOCO",
    "لدنيو": "LDNIO",
    "يسيدو": "Yesido",
    "ويو": "WiWU",
    "بورسودو": "Porodo",
    "سندم": "SENDEM",
    "سينديم": "SENDEM",
}


def normalize_brand(title: str, explicit_brand: str = "", categories: list[str] | None = None, default_brand: str = "Generic") -> str:
    exp = clean_text(explicit_brand or "", 120)
    if exp:
        low = exp.lower()
        # Clean Amazon byline clutter
        low = re.sub(r"^visit the\s+|\s+store$|^brand:\s*", "", low).strip()
        exp_clean = re.sub(r"^Visit the\s+|\s+Store$|^Brand:\s*", "", exp, flags=re.I).strip()
        if exp_clean in AR_BRAND_NORMALIZE:
            return AR_BRAND_NORMALIZE[exp_clean]
        if low in AR_BRAND_NORMALIZE:
            return AR_BRAND_NORMALIZE[low]
        for b in BATCH2_BRANDS:
            if b.lower() == low:
                if b.lower() == "hainoteko":
                    return "Haino Teko"
                if b.lower() == "vidvie":
                    return "VIDVIE"
                if b.lower() == "plokama":
                    return "Plokama"
                if b.lower() == "hollyview":
                    return "HollyView"
                if b.lower() == "joyroom":
                    return "JOYROOM"
                if b.lower() == "ugreen":
                    return "UGREEN"
                if b.lower() == "aukey":
                    return "AUKEY"
                if b.lower() == "ravpower":
                    return "RAVPower"
                if b.lower() == "eufy":
                    return "eufy"
                if b.lower() == "oppo":
                    return "OPPO"
                return b
        if exp_clean and low not in ("none", "generic", "unknown", "eloroby", "etisal", "amazon", "default brand", "default", "three", "three egypt", "vontx", "juomla", "kimostore", "target", "target store", "elshennawy", "3rafoty"):
            return exp_clean

    hay = " ".join([title or "", exp, " ".join(categories or [])]).lower()
    for b in BATCH2_BRANDS:
        if re.search(r"(?<![a-z0-9])" + re.escape(b.lower()) + r"(?![a-z0-9])", hay):
            if b.lower() == "hainoteko":
                return "Haino Teko"
            if b.lower() == "vidvie":
                return "VIDVIE"
            if b.lower() == "plokama":
                return "Plokama"
            if b.lower() == "hollyview":
                return "HollyView"
            return b
    return base_detect_brand(title, exp, categories, default_brand)


def map_batch2_category(title: str, source_cats: list[str] | None = None, source_url: str = "") -> str:
    text = " ".join([title or "", " ".join(source_cats or []), source_url or ""]).lower()
    if any(k in text for k in ["feature-phone", "feature phone", "هواتف بأزرار", "هواتف زراير"]):
        return "feature_phones"
    if any(k in text for k in ["smartphone", "smart-phone", "iphone", "موبايل", "الهواتف الذكية", "هاتف ذكي", "tablet", "تابلت"]):
        if "iphone" in text or ("apple" in text and "smart-phone" in text):
            if not any(acc in text for acc in ["cable", "charger", "case", "cover", "holder", "screen", "bracket", "stand", "mount", "neck", "strap", "band", "earphone", "headphone", "tripod", "softbox", "mic", "كفر", "اسكرين", "شاحن", "كابل", "حامل", "ستاند"]):
                return "iphones"
        if not any(acc in text for acc in ["cable", "charger", "case", "cover", "holder", "screen", "bracket", "stand", "mount", "neck", "strap", "band", "earphone", "headphone", "tripod", "softbox", "mic", "كفر", "اسكرين", "شاحن", "كابل", "حامل", "ستاند"]):
            return "smartphones"
    if any(k in text for k in ["jump starter", "air compressor", "car-accessories", "اكسسورات عربية", "إكسسوارات عربية", "ضاغط هواء", "جامب ستارتر", "كار اكسسوار"]):
        if any(k in text for k in ["car charger", "شاحن سيارة"]):
            return "car_chargers"
        return "car_accessories"
    if any(k in text for k in ["car charger", "mobile-accessories-car-charger", "شاحن سيارة", "شاحن واكسسورات عربية"]):
        return "car_chargers"
    if any(k in text for k in ["strap", "watch band", "سوار", "استيك"]):
        if any(k in text for k in ["watch", "apple watch", "smartwatch", "ساعة"]):
            return "straps_bands"
    if any(k in text for k in ["smart watch", "smartwatch", "wearables-smart-watches", "wearables-smart-band", "ساعة ذكية", "ساعات ذكية", "سمارت باند", "smart band"]):
        return "smartwatches"
    if any(k in text for k in ["tasbih", "smart ring", "خاتم"]):
        return "smart_rings"
    if any(k in text for k in ["microphone", "lavalier", "lark ", "gimbal", "stabilizer", "ring light", "tripod", "selfie stick", "studio light", "softbox", "soft box", "ليد إضاءة", "ترايبود", "رينج لايت", "مايك", "ميكروفون", "جيمبال", "حامل تصوير"]):
        return "photography_mics"
    if any(k in text for k in ["car holder", "phone holder", "desktop holder", "holder", "stand", "mount", "bracket", "حامل", "ستاند"]):
        return "holders_stands"
    if any(k in text for k in ["power bank", "powerbank", "power house", "باور بانك", "باور هاوس"]):
        return "powerbanks"
    if any(k in text for k in ["speaker", "soundbar", "سبيكر", "مكبر صوت", "مكبرات صوت", "conference speaker"]):
        return "speakers"
    if any(k in text for k in ["over-ear", "headphone", "سماعة رأس", "سماعه راس", "هيدفون"]):
        return "headphones"
    if any(k in text for k in ["earbud", "earphone", "tws", "neckband", "airpod", "سماعة", "سماعات", "اوديو", "إيربودز"]):
        return "headsets"
    if any(k in text for k in ["wireless charger", "wireless-charger", "magsafe", "شاحن لاسلك"]):
        return "wireless_chargers"
    if any(k in text for k in ["power strip", "charging station", "مشترك كهرباء"]):
        return "desktop_chargers"
    if any(k in text for k in ["wall-charger", "travel-charger", "universal-travel-adapters", "charger", "gan ", "شاحن", "محولات و شواحن"]):
        return "chargers"
    if any(k in text for k in ["adapter", "pd ", "محول"]) and "cable" not in text and "كابل" not in text:
        return "chargers"
    if any(k in text for k in ["cable", "cord", "كابل", "كابلات", "وصلة"]):
        return "cables"
    if any(k in text for k in ["hub", "otg", "splitter", "converter", "هاب", "محول"]):
        return "adapters"
    if any(k in text for k in ["screen-protector", "tempered glass", "اسكرين"]):
        return "screen_protectors"
    if any(k in text for k in ["case", "cover", "كفر", "جراب"]):
        return "cases_protection"
    if any(k in text for k in ["smart-tracking", "smarttag", "tracker", "airtag", "مراقبة ذكية", "تتبع"]):
        return "trackers"
    return "accessories"


def save_site_json(site: str, items: list[dict]):
    os.makedirs(OUT_DIR, exist_ok=True)
    out_path = os.path.join(OUT_DIR, f"{site}.json")
    with open(out_path, "w", encoding="utf-8") as f:
        json.dump(items, f, ensure_ascii=False, indent=2)
    avg_img = round(sum(len(it.get("images") or []) for it in items) / max(1, len(items)), 2)
    print(f"[SAVE] {out_path} -> {len(items)} products (avg images: {avg_img})")


# ==============================================================================
# 1. ELOROBY (`eloroby`) - https://www.eloroby.com/brands
# ==============================================================================
ELOROBY_BRAND_SLUGS = [
    ("W&O", "wo-gudhu"),
    ("Anker", "anker-syc4y"),
    ("JOYROOM", "joyroom-xkequ"),
    ("JBL", "jbl-vyjoo"),
    ("SODO", "sodo-iylzx"),
    ("Oraimo", "oraimo-fmldy"),
    ("Hollyland", "hollyand-qnd1f"),
    ("Telzeal", "telzeal-pcs4f"),
    ("Telzeal", "Telzeal-J5Nwi"),
    ("Choetech", "choetech-dyqmy"),
    ("NeePho", "NeePho-N3Mbn"),
    ("Realme", "realme-exjzn"),
    ("Green Lion", "GREEN-4id0p"),
    ("Green Lion", "GREEN-LION-prHSa"),
    ("ONEMUST", "ONEMUST-Nw39L"),
    ("PLOKAMA", "PLOKAMA-k6C5P"),
    ("Redmi", "Redmi-gJWNz"),
    ("Infinix", "INFINIX-hKElW"),
    ("iQIBLA", "iQIBLA-Pw2nZ"),
]


def scrape_eloroby() -> list[dict]:
    print(f"\n=== [1] Scraping Eloroby ({len(ELOROBY_BRAND_SLUGS)} brand listings) ===")
    sess = requests.Session()
    sess.headers.update({**BROWSER_HEADERS, "Accept-Language": "ar-EG,ar;q=0.9,en;q=0.8"})

    url_brand_map: dict[str, tuple[str, str]] = {}
    for brand_label, slug in ELOROBY_BRAND_SLUGS:
        brand_page_url = f"https://www.eloroby.com/brand/{slug}"
        next_url: str | None = brand_page_url
        visited_listing = set()
        found_for_brand = 0

        while next_url and next_url not in visited_listing:
            visited_listing.add(next_url)
            r = fetch_with_retry(sess, next_url, timeout=25)
            if not r or r.status_code != 200:
                print(f"  [WARN] HTTP {r.status_code if r else 'ERR'} on {next_url}")
                break
            soup = BeautifulSoup(r.text, "html.parser")
            for a in soup.find_all("a", href=True):
                full = urljoin("https://www.eloroby.com", a["href"])
                if "/product/" in full and "/product/variant-price" not in full:
                    full_clean = full.split("#")[0]
                    if full_clean not in url_brand_map:
                        url_brand_map[full_clean] = (brand_label, brand_page_url)
                        found_for_brand += 1
            nxt = soup.select_one('a[rel="next"], .pagination a[aria-label*="Next"]')
            next_url = urljoin("https://www.eloroby.com", nxt["href"]) if nxt and nxt.get("href") else None
        print(f"  Brand '{brand_label}' ({slug}): +{found_for_brand} product URLs")

    product_items = list(url_brand_map.items())
    print(f"  Total unique product URLs across selected Eloroby brands: {len(product_items)}")
    out: list[dict] = []

    def fetch_one(entry: tuple[str, tuple[str, str]]) -> dict | None:
        url, (brand_hint, brand_page_url) = entry
        r = fetch_with_retry(sess, url, timeout=25)
        if not r or r.status_code != 200:
            print(f"  [SKIP] HTTP {r.status_code if r else 'ERR'} on {url}")
            return None
        soup = BeautifulSoup(r.text, "html.parser")

        def meta_val(prop: str) -> str:
            m = soup.find("meta", attrs={"property": prop}) or soup.find("meta", attrs={"name": prop})
            return clean_text(m.get("content", ""), 500) if m else ""

        og_title = meta_val("og:title")
        # H1 first tag is modal notice ('تنويه هام'), so grab the actual product heading
        h_candidates = [
            clean_text(h.get_text(" ", strip=True), 350)
            for h in soup.select("h1, h2")
            if clean_text(h.get_text(" ", strip=True), 100)
            and clean_text(h.get_text(" ", strip=True), 100) not in ("تنويه هام", "مميزات المنتج", "المواصفات التقنية", "المنتجات ذات الصلة")
        ]
        title_ar = h_candidates[0] if h_candidates else og_title
        title_en = og_title or title_ar

        brand_raw = meta_val("product:brand") or brand_hint
        brand = normalize_brand(f"{title_en} {title_ar}", brand_raw, [brand_hint], default_brand=brand_hint)

        price_str = meta_val("product:price:amount") or ""
        if not price_str:
            p_el = soup.select_one("strong.fs-16.fw-700.text-primary")
            if p_el:
                price_str = p_el.get_text(" ", strip=True)
        m_price = re.search(r"(\d[\d,]*\.?\d*)", price_str.replace(",", ""))
        source_price = float(m_price.group(1)) if m_price else None

        avail = meta_val("product:availability").lower()
        in_stock = "out of stock" not in avail

        # Strictly extract from main .product-gallery (avoids duplicate thumbs & related-products carousel!)
        raw_imgs: list[str] = []
        for img in soup.select(".product-gallery img"):
            src = img.get("data-src") or img.get("src") or ""
            if src:
                raw_imgs.append(urljoin("https://www.eloroby.com", src))
        og_img = meta_val("og:image")
        if og_img and not raw_imgs:
            raw_imgs.append(og_img)
        images = dedupe_urls(raw_imgs)

        desc_box = soup.select_one(".aiz-editor-data") or soup.select_one("#tab_default_1")
        desc_html = str(desc_box) if desc_box else ""
        desc_ar, features, specs = parse_html_bullets_and_specs(desc_html)
        if not desc_ar:
            desc_ar = clean_text(meta_val("og:description"), 2000)

        # Also extract "key: value" lines from tech specs bullet list
        for feat in features:
            if ":" in feat and len(feat.split(":", 1)[0]) <= 50:
                k, v = feat.split(":", 1)
                specs.setdefault(k.strip(" :•-"), v.strip())

        breadcrumbs = [
            clean_text(li.get_text(" ", strip=True), 120)
            for li in soup.select("ul.breadcrumb li a, .breadcrumb li a")
            if clean_text(li.get_text(" ", strip=True), 120) and "الرئيسية" not in li.get_text()
        ]
        source_cats = list(dict.fromkeys([*breadcrumbs, brand]))

        variants = []
        for opt in soup.select("form#option-choice-form input[type='radio']"):
            val = clean_text(opt.get("value") or "", 100)
            if val and not val.startswith("#"):
                variants.append({"title": val})
        for col_sp in soup.select("form#option-choice-form span.aiz-megabox-elem[data-title], form#option-choice-form label[data-title]"):
            ct = clean_text(col_sp.get("data-title") or "", 100)
            if ct and not any(v.get("color") == ct for v in variants):
                variants.append({"color": ct})

        slug = urlparse(url).path.rstrip("/").split("/")[-1]
        suggested_cat = map_batch2_category(f"{title_en} {title_ar}", source_cats, url)

        return {
            "id": make_id("eloroby", slug or url),
            "source_site": "eloroby",
            "source_domain": "www.eloroby.com",
            "source_url": url,
            "source_product_id": meta_val("product:retailer_item_id") or slug,
            "sku": slug[:120],
            "model_name": title_en[:180],
            "name_ar": title_ar[:350],
            "name_en": title_en[:350],
            "brand": brand,
            "source_category": " > ".join(source_cats)[:480],
            "source_categories": source_cats[:10],
            "suggested_category": suggested_cat,
            "source_price": source_price,
            "source_currency": "EGP",
            "source_in_stock": in_stock,
            "images": images,
            "description_ar": desc_ar[:8000],
            "description_en": clean_text(meta_val("og:description"), 4000) or title_en,
            "features": features[:35],
            "specs": specs,
            "variants": variants[:30],
            "extra_data": {"brand_page": brand_page_url, "brand_hint": brand_hint},
        }

    with ThreadPoolExecutor(max_workers=6) as ex:
        done = 0
        for res in ex.map(fetch_one, product_items):
            done += 1
            if res:
                out.append(res)
            if done % 25 == 0 or done == len(product_items):
                print(f"  Fetched Eloroby products: {done}/{len(product_items)} (saved={len(out)})")

    save_site_json("eloroby", out)
    return out


# ==============================================================================
# 2. ETISAL STORE (`etisal`) - https://etisalstore.com/ar
# ==============================================================================
ETISAL_TARGET_SLUGS = [
    ("mobile-accessories", "اكسسوارات الموبايل"),
    ("mobiles", "الموبايلات والتابلت"),
    ("audio-products", "السماعات والصوتيات"),
    ("smart-home", "المنزل الذكي"),
    ("wearables-products-4", "أجهزة قابلة للارتداء"),
    ("car-accessories", "إكسسوارات عربية"),
    ("car-accessories-ar", "إكسسوارات عربية"),
]


def _extract_etisal_detail(session: requests.Session, slug: str) -> dict | None:
    url = f"https://etisalstore.com/ar/{slug}"
    r = fetch_with_retry(session, url, timeout=22, retries=3)
    if not r or r.status_code != 200:
        return None
    soup = BeautifulSoup(r.text, "html.parser")
    ng = soup.find("script", id="ng-state")
    if not ng or not ng.string:
        return None
    try:
        data = json.loads(ng.string)
    except Exception:
        return None

    entry = None
    for k, v in data.items():
        if k.startswith("detail-product:"):
            entry = v
            break
    if not isinstance(entry, dict):
        return None

    # SuperCommerce ng-state nests under b.data.product or data.product
    pobj = (
        (entry.get("b") or {}).get("data", {}).get("product")
        or (entry.get("data") or {}).get("product")
        or entry.get("product")
    )
    return pobj if isinstance(pobj, dict) else None


def scrape_etisal() -> list[dict]:
    print("\n=== [2] Scraping Etisal Store (all requested categories & links) ===")
    api_headers = {
        "User-Agent": BROWSER_HEADERS["User-Agent"],
        "Accept": "application/json",
        "Accept-Language": "ar,en;q=0.9",
        "lang": "ar",
        "web-url": "https://etisalstore.com",
        "Origin": "https://etisalstore.com",
        "Referer": "https://etisalstore.com/",
    }
    sess = requests.Session()

    # Step 1: Collect every product across all 6 requested category groups via API
    by_slug: dict[str, dict] = {}
    for cat_slug, cat_label in ETISAL_TARGET_SLUGS:
        page = 1
        cat_count = 0
        while True:
            try:
                resp = sess.post(
                    "https://api.etisalstore.com/api/customer/products/search",
                    headers=api_headers,
                    json={"category_slug": cat_slug, "page": page},
                    timeout=20,
                )
            except Exception as e:
                print(f"  [etisal] API error {cat_slug} p{page}: {e}")
                break
            if resp.status_code != 200:
                print(f"  [etisal] HTTP {resp.status_code} on {cat_slug} p{page}")
                break
            d = (resp.json() or {}).get("data") or {}
            prods = d.get("products") or []
            if not prods:
                break
            for p in prods:
                slug = (p.get("slug") or "").strip()
                if not slug:
                    continue
                cat_count += 1
                if slug not in by_slug:
                    by_slug[slug] = {"search": p, "requested_sections": [cat_label]}
                else:
                    if cat_label not in by_slug[slug]["requested_sections"]:
                        by_slug[slug]["requested_sections"].append(cat_label)
            total_pages = int(d.get("total") or 1)
            if page >= total_pages:
                break
            page += 1
            time.sleep(0.15)
        print(f"  Category '{cat_slug}' ({cat_label}): fetched {cat_count} entries")

    slugs = list(by_slug.keys())
    print(f"  Total unique product slugs discovered across all 6 Etisal categories: {len(slugs)}")

    # Step 2: Concurrently fetch SSR detail-product pages for full descriptions, specs & all gallery images
    ssr_sess = requests.Session()
    ssr_sess.headers.update({**BROWSER_HEADERS, "Accept-Language": "ar,en;q=0.9"})

    details_map: dict[str, dict | None] = {}
    done = 0
    with ThreadPoolExecutor(max_workers=8) as ex:
        fut_map = {ex.submit(_extract_etisal_detail, ssr_sess, slug): slug for slug in slugs}
        for fut in as_completed(fut_map):
            slug = fut_map[fut]
            try:
                details_map[slug] = fut.result()
            except Exception:
                details_map[slug] = None
            done += 1
            if done % 50 == 0 or done == len(slugs):
                print(f"  Fetched Etisal product details: {done}/{len(slugs)}")

    # Step 3: Build clean normalized catalog objects
    out: list[dict] = []
    for slug in slugs:
        entry = by_slug[slug]
        sp = entry["search"]
        dp = details_map.get(slug) or {}
        req_cats = entry["requested_sections"]

        name_ar = clean_text(dp.get("name_ar") or sp.get("name_ar") or sp.get("name") or dp.get("name"), 350)
        name_en = clean_text(dp.get("name_en") or sp.get("name_en") or sp.get("encoded_name_en") or name_ar, 350)

        # Merge brand info carefully (search API returns English brand.name like "Itel")
        sp_brand = sp.get("brand") if isinstance(sp.get("brand"), dict) else {}
        dp_brand = dp.get("brand") if isinstance(dp.get("brand"), dict) else {}
        raw_brand = (
            sp_brand.get("name_en")
            or dp_brand.get("name_en")
            or sp_brand.get("name")
            or dp_brand.get("name")
            or dp_brand.get("name_ar")
            or ""
        )
        brand = normalize_brand(f"{name_en} {name_ar}", str(raw_brand), req_cats, default_brand="Generic")

        # Merge ALL images from detail page + search response
        raw_imgs: list[str] = []
        for src_list in [dp.get("images"), sp.get("images")]:
            if isinstance(src_list, list):
                for img_obj in src_list:
                    if isinstance(img_obj, dict):
                        if img_obj.get("deleted_at"):
                            continue
                        u = img_obj.get("url") or img_obj.get("image")
                        if u:
                            raw_imgs.append(u)
                    elif isinstance(img_obj, str):
                        raw_imgs.append(img_obj)
        for single_img in [dp.get("image"), sp.get("image")]:
            if isinstance(single_img, str) and single_img:
                raw_imgs.append(single_img)
        images = dedupe_urls(raw_imgs)

        # Price & stock
        price_raw = dp.get("price") if dp.get("price") is not None else sp.get("price")
        disc_raw = dp.get("discount_price") if dp.get("discount_price") is not None else sp.get("discount_price")
        try:
            price_num = float(price_raw) if price_raw not in (None, "", 0, "0") else None
        except Exception:
            price_num = None
        try:
            disc_num = float(disc_raw) if disc_raw not in (None, "", 0, "0") else None
        except Exception:
            disc_num = None
        source_price = disc_num if (disc_num and disc_num > 0) else price_num

        stock_val = dp.get("stock") if dp.get("stock") is not None else sp.get("stock")
        in_stock_flag = dp.get("in_stock") if "in_stock" in dp else sp.get("in_stock")
        in_stock = bool(in_stock_flag) and (stock_val is None or float(stock_val or 0) > 0)

        # Categories hierarchy
        cat_obj = dp.get("category") if isinstance(dp.get("category"), dict) else sp.get("category")
        source_cats: list[str] = list(req_cats)
        cat_slugs_for_map: list[str] = []
        if isinstance(cat_obj, dict):
            c_ar = clean_text(cat_obj.get("name_ar") or cat_obj.get("name") or "", 120)
            if c_ar and c_ar not in source_cats:
                source_cats.append(c_ar)
            if cat_obj.get("slug"):
                cat_slugs_for_map.append(str(cat_obj["slug"]))
            for sc in cat_obj.get("sub_categories") or []:
                if isinstance(sc, dict):
                    s_name = clean_text(sc.get("name_ar") or sc.get("name") or "", 120)
                    if s_name and s_name not in source_cats and s_name.lower() != brand.lower():
                        source_cats.append(s_name)
                    if sc.get("slug"):
                        cat_slugs_for_map.append(str(sc["slug"]))

        # Parse rich HTML descriptions & specs
        details_obj = dp.get("details") if isinstance(dp.get("details"), dict) else {}
        html_ar = "\n".join(filter(None, [
            dp.get("description_ar") or "",
            dp.get("long_description_ar") or "",
            details_obj.get("description") or "",
        ]))
        html_en = "\n".join(filter(None, [
            dp.get("description_en") or "",
            dp.get("long_description_en") or "",
        ]))
        desc_ar, feats_ar, specs_ar = parse_html_bullets_and_specs(html_ar)
        desc_en, feats_en, specs_en = parse_html_bullets_and_specs(html_en)

        specs: dict[str, str] = {}
        specs.update(specs_ar)
        for k, v in specs_en.items():
            specs.setdefault(k, v)
        if dp.get("weight") not in (None, "", 0, "0"):
            specs.setdefault("Weight", str(dp["weight"]))
        for cf in dp.get("custom_fields") or []:
            if isinstance(cf, dict):
                ck = clean_text(cf.get("name_ar") or cf.get("name") or cf.get("key") or "", 80)
                cv = clean_text(cf.get("value_ar") or cf.get("value") or "", 200)
                if ck and cv:
                    specs[ck] = cv

        features = list(dict.fromkeys([*feats_ar, *feats_en]))[:35]

        # Variants
        variants = []
        for pv in dp.get("product_variants") or sp.get("product_variants") or []:
            if isinstance(pv, dict):
                v_name = clean_text(pv.get("name") or pv.get("name_en") or "", 200)
                if v_name:
                    variants.append({
                        "title": v_name,
                        "sku": pv.get("sku"),
                        "price": pv.get("discount_price") or pv.get("price"),
                        "url": pv.get("share_link"),
                    })

        source_url = sp.get("share_link") or f"https://etisalstore.com/ar/{slug}"
        suggested_cat = map_batch2_category(f"{name_en} {name_ar}", [*source_cats, *cat_slugs_for_map], source_url)

        out.append({
            "id": make_id("etisal", slug),
            "source_site": "etisal",
            "source_domain": "etisalstore.com",
            "source_url": source_url,
            "source_product_id": str(dp.get("parent_id") or dp.get("id") or sp.get("id") or slug),
            "sku": clean_text(str(dp.get("sku") or sp.get("sku") or ""), 140) or None,
            "model_name": name_en[:180],
            "name_ar": name_ar[:350],
            "name_en": name_en[:350],
            "brand": brand,
            "source_category": " > ".join(source_cats)[:480],
            "source_categories": source_cats[:12],
            "suggested_category": suggested_cat,
            "source_price": source_price,
            "source_currency": "EGP",
            "source_in_stock": in_stock,
            "images": images,
            "description_ar": (desc_ar or desc_en)[:8000],
            "description_en": (desc_en or desc_ar)[:8000],
            "features": features,
            "specs": specs,
            "variants": variants[:30],
            "extra_data": {
                "regular_price": price_num,
                "discount_price": disc_num,
                "stock": stock_val,
                "requested_sections": req_cats,
            },
        })

    save_site_json("etisal", out)
    return out


# ==============================================================================
# 3. AMAZON.EG (`amazon_eg`)
# ==============================================================================
AMAZON_SEARCH_QUERIES = [
    ("HainoTeko Germany", "https://www.amazon.eg/s?k=HainoTeko+Germany&language=en&ref=bl_dp_s_web_0"),
    ("VIDVIE", "https://www.amazon.eg/s?k=VIDVIE&language=en&ref=bl_dp_s_web_0"),
    ("Plokama", "https://www.amazon.eg/s?k=Plokama&language=en&ref=bl_dp_s_web_0"),
]

# Pre-collected from HollyView Store (6 store tabs) via browser before JOYROOM hit Amazon anti-bot gate,
# plus non-gated editorial ASINs already observed directly from Infinix Store SSR HTML.
AMAZON_STORE_SEED_ASINS = {
    "HollyView": [
        "B0BHSBP7CB", "B0C5R9H796", "B0C65R3ZBZ", "B0C68LQXSC", "B0CP7QXWPN",
        "B0CPQ3HVFN", "B0CPQ4ZT33", "B0CYPKY5ZH", "B0D72XZ6VR", "B0D9BLBLW8",
        "B0DCFRY7J8", "B0DNQ5D1H4", "B0DNQ8CLXR", "B0DQ4YJ9L6", "B0DRBJSTBH",
        "B0F2TBX2BV", "B0F2YZBK73", "B0F321MMBQ", "B0F3226Z3Q", "B0F3CV3RMQ",
        "B0F66GCVVS", "B0FLK6F3LM", "B0FMYVP4PJ", "B0G6YGN9HV", "B0H1W4Z6BF",
    ],
    "Infinix_Store": [
        "B0DM8YRJ1V", "B0DNY2S77Z", "B0DM9F26QH",
    ],
}


def _is_amazon_bot_gate(html_text: str) -> bool:
    low = (html_text or "").lower()
    return (
        "validatecaptcha" in low
        or "enter the characters you see below" in low
        or "opfcaptcha" in low
        or "sorry, we just need to make sure you're not a robot" in low
    )


def _extract_balanced_json_array(text: str, start_idx: int) -> list | None:
    if start_idx < 0 or start_idx >= len(text) or text[start_idx] != "[":
        return None
    depth = 0
    in_str = False
    esc = False
    for i in range(start_idx, min(len(text), start_idx + 120000)):
        ch = text[i]
        if in_str:
            if esc:
                esc = False
            elif ch == "\\":
                esc = True
            elif ch == '"':
                in_str = False
        else:
            if ch == '"':
                in_str = True
            elif ch == "[":
                depth += 1
            elif ch == "]":
                depth -= 1
                if depth == 0:
                    snippet = text[start_idx:i + 1]
                    try:
                        return json.loads(snippet)
                    except Exception:
                        try:
                            return json.loads(snippet.replace("\\'", "'"))
                        except Exception:
                            return None
    return None


def _amazon_extract_gallery(html_text: str, soup: BeautifulSoup) -> list[str]:
    urls: list[str] = []
    # 1. Primary gallery array: 'colorImages': { 'initial': (A.$.parseJSON(')?[...] }
    m_ci = re.search(r"['\"]colorImages['\"]\s*:\s*\{\s*['\"]initial['\"]\s*:.{0,45}?\[", html_text, re.S)
    if m_ci:
        arr = _extract_balanced_json_array(html_text, m_ci.end() - 1)
        if isinstance(arr, list):
            for obj in arr:
                if not isinstance(obj, dict):
                    continue
                u = obj.get("hiRes") or obj.get("large") or obj.get("mainUrl")
                if not u and isinstance(obj.get("main"), dict) and obj["main"]:
                    # Pick largest resolution key
                    u = max(obj["main"].keys(), key=lambda k: sum(obj["main"][k]) if isinstance(obj["main"][k], list) else 0)
                if u:
                    urls.append(u)

    # 2. Fallback: 'imageGalleryData' JSON array
    if not urls:
        m_igd = re.search(r"['\"]imageGalleryData['\"]\s*:\s*\[", html_text)
        if m_igd:
            arr = _extract_balanced_json_array(html_text, m_igd.end() - 1)
            if isinstance(arr, list):
                for obj in arr:
                    if isinstance(obj, dict):
                        u = obj.get("mainUrl") or obj.get("hiRes") or obj.get("large")
                        if u:
                            urls.append(u)

    # 3. Fallback: landingImage dynamic/hiRes attributes
    if not urls:
        landing = soup.select_one("#landingImage, #imgBlkFront")
        if landing:
            if landing.get("data-old-hires"):
                urls.append(landing["data-old-hires"])
            dyn = landing.get("data-a-dynamic-image")
            if dyn:
                try:
                    d_obj = json.loads(dyn)
                    urls.extend(sorted(d_obj.keys(), key=lambda k: sum(d_obj[k]) if isinstance(d_obj[k], list) else 0, reverse=True))
                except Exception:
                    pass
            if landing.get("src"):
                urls.append(landing["src"])

    # Deduplicate by Amazon image asset ID so same photo at two sizes never appears twice
    deduped = dedupe_urls(urls)
    seen_asset_ids: set[str] = set()
    final: list[str] = []
    for u in deduped:
        m_id = re.search(r"/images/I/([^./?]+)", u)
        key = m_id.group(1) if m_id else u
        if key not in seen_asset_ids:
            seen_asset_ids.add(key)
            final.append(u)
    return final


def _amazon_get_polite(sess: requests.Session, url: str, retries: int = 3) -> requests.Response | None:
    for attempt in range(retries):
        try:
            r = sess.get(url, timeout=25)
            if _is_amazon_bot_gate(r.text):
                return r
            if r.status_code in (429, 503) and attempt < retries - 1:
                time.sleep(2.5 * (attempt + 1) + random.uniform(0.3, 1.0))
                continue
            return r
        except Exception:
            if attempt < retries - 1:
                time.sleep(1.5 * (attempt + 1))
    return None


def scrape_amazon_eg() -> list[dict]:
    print("\n=== [3] Scraping Amazon.eg (HainoTeko Germany, VIDVIE, Plokama, HollyView, Infinix) ===")
    cache_path = os.path.join(OUT_DIR, "_amazon_eg_cache.json")
    os.makedirs(OUT_DIR, exist_ok=True)
    cached_by_asin: dict[str, dict] = {}
    if os.path.exists(cache_path):
        try:
            with open(cache_path, "r", encoding="utf-8") as cf:
                cached_by_asin = json.load(cf)
            print(f"  Loaded {len(cached_by_asin)} cached Amazon ASINs from previous run")
        except Exception:
            cached_by_asin = {}

    sess = requests.Session()
    sess.headers.update({
        **BROWSER_HEADERS,
        "Sec-Fetch-Dest": "document",
        "Sec-Fetch-Mode": "navigate",
        "Sec-Fetch-Site": "same-origin",
    })
    # Warmup homepage session cookies gently
    r0 = _amazon_get_polite(sess, "https://www.amazon.eg/?language=en")
    if not r0 or _is_amazon_bot_gate(r0.text):
        print("  [STOP] Amazon.eg homepage triggered bot verification gate! Aborting cleanly without bypass.")
        return list(cached_by_asin.values())
    time.sleep(1.2)

    # Track ASIN -> metadata hints from discovery source
    asin_sources: dict[str, dict] = {}
    for brand_tag, seed_list in AMAZON_STORE_SEED_ASINS.items():
        for asin in seed_list:
            asin_sources.setdefault(asin, {"sources": [], "brand_hint": brand_tag.replace("_Store", "")})
            if brand_tag not in asin_sources[asin]["sources"]:
                asin_sources[asin]["sources"].append(brand_tag)

    # Collect search pages (skipping Sponsored AdHolder cards so only genuine brand products are included)
    bot_blocked_url: str | None = None
    for q_label, start_url in AMAZON_SEARCH_QUERIES:
        if bot_blocked_url:
            break
        cur_url: str | None = start_url
        page_num = 1
        found_q = 0
        while cur_url and page_num <= 12:
            r = _amazon_get_polite(sess, cur_url)
            if not r:
                break
            if _is_amazon_bot_gate(r.text):
                bot_blocked_url = cur_url
                print(f"  [STOP] Bot gate encountered on search {cur_url}. Stopping cleanly!")
                break
            if r.status_code != 200:
                print(f"  [WARN] HTTP {r.status_code} on {cur_url}")
                break
            soup = BeautifulSoup(r.text, "html.parser")
            items = soup.select('div[data-component-type="s-search-result"][data-asin]')
            page_new = 0
            for el in items:
                classes = " ".join(el.get("class") or [])
                if "AdHolder" in classes:
                    continue
                asin = (el.get("data-asin") or "").strip()
                if not asin or not re.match(r"^B0[A-Z0-9]{8}$", asin):
                    continue
                title_el = el.select_one("h2")
                card_title = clean_text(title_el.get_text(" ", strip=True), 250) if title_el else ""
                # Only keep search items if brand match holds or if organic non-sponsored
                entry = asin_sources.setdefault(asin, {"sources": [], "brand_hint": q_label, "card_title": card_title})
                if q_label not in entry["sources"]:
                    entry["sources"].append(q_label)
                page_new += 1
                found_q += 1
            print(f"  Search '{q_label}' page {page_num}: {page_new} organic ASINs")
            nxt = soup.select_one("a.s-pagination-next:not(.s-pagination-disabled)")
            cur_url = urljoin("https://www.amazon.eg", nxt["href"]) if nxt and nxt.get("href") else None
            page_num += 1
            time.sleep(random.uniform(1.2, 2.2))
        print(f"  Total organic ASINs for '{q_label}': {found_q}")

    all_asins = list(asin_sources.keys())
    pending_asins = [a for a in all_asins if a not in cached_by_asin]
    print(f"  Total unique Amazon ASINs queued: {len(all_asins)} (to fetch: {len(pending_asins)}, cached: {len(all_asins) - len(pending_asins)})")

    for idx, asin in enumerate(pending_asins, 1):
        if bot_blocked_url:
            break
        dp_url = f"https://www.amazon.eg/-/en/dp/{asin}"
        r = _amazon_get_polite(sess, dp_url)
        if not r:
            print(f"  [{idx}/{len(pending_asins)}] {asin} -> failed request")
            continue
        if _is_amazon_bot_gate(r.text):
            bot_blocked_url = dp_url
            print(f"  [STOP] Bot gate hit on {dp_url}! Stopping cleanly & preserving {len(cached_by_asin)} scraped products.")
            break
        if r.status_code != 200:
            print(f"  [{idx}/{len(pending_asins)}] {asin} -> HTTP {r.status_code}")
            time.sleep(1.5)
            continue

        soup = BeautifulSoup(r.text, "html.parser")
        title_el = soup.select_one("#productTitle")
        title_en = clean_text(title_el.get_text(" ", strip=True), 350) if title_el else clean_text(asin_sources[asin].get("card_title", asin), 350)
        if not title_en:
            continue

        # Specs & Brand
        specs: dict[str, str] = {}
        for tr in soup.select("#productOverview_feature_div tr, #productDetails_techSpec_section_1 tr, #productDetails_detailBullets_sections1 tr"):
            cells = tr.select("th, td")
            if len(cells) >= 2:
                k = clean_text(cells[0].get_text(" ", strip=True), 120).strip(" :\u200e\u200f")
                v = clean_text(cells[1].get_text(" ", strip=True), 300).strip(" \u200e\u200f")
                if k and v:
                    specs[k] = v
        for li in soup.select("#detailBullets_feature_div li span.a-list-item"):
            txt = clean_text(li.get_text(" ", strip=True), 400).replace("\u200e", "").replace("\u200f", "")
            if ":" in txt:
                k, v = txt.split(":", 1)
                k = clean_text(k, 120).strip(" :\n\t")
                v = clean_text(v, 300).strip()
                if k and v and k.lower() not in ("best sellers rank", "customer reviews"):
                    specs.setdefault(k, v)

        byline = clean_text(soup.select_one("#bylineInfo").get_text(" ", strip=True), 150) if soup.select_one("#bylineInfo") else ""
        explicit_brand = specs.get("Brand") or specs.get("Brand Name") or byline
        hint = asin_sources[asin].get("brand_hint", "")
        breadcrumbs = [clean_text(a.get_text(" ", strip=True), 120) for a in soup.select("#wayfinding-breadcrumbs_feature_div a") if clean_text(a.get_text(" ", strip=True), 120)]

        # Detect brand cleanly; use store-seed hint as fallback only for curated store pages
        is_store_seed = any(s in ("HollyView", "Infinix_Store") for s in asin_sources[asin]["sources"])
        fallback_brand = ("HollyView" if "HollyView" in asin_sources[asin]["sources"] else "Infinix") if is_store_seed else "Generic"
        brand = normalize_brand(title_en, explicit_brand, breadcrumbs, default_brand=fallback_brand)

        # Gallery images (ALL hiRes/large slides from colorImages/imageGalleryData)
        images = _amazon_extract_gallery(r.text, soup)
        aplus_imgs = dedupe_urls([
            img.get("data-src") or img.get("src") or ""
            for img in soup.select("#aplus img")
            if "grey-pixel" not in (img.get("src") or "").lower()
        ])

        # Price (skip empty hidden placeholders and strikethrough .a-text-price)
        source_price = None
        for p_sel in (
            "#corePriceDisplay_desktop_feature_div .a-price:not(.a-text-price) .a-offscreen",
            "#corePrice_feature_div .a-price:not(.a-text-price) .a-offscreen",
            "#apex_desktop .a-price:not(.a-text-price) .a-offscreen",
            ".a-price:not(.a-text-price) .a-offscreen",
            "#priceblock_ourprice",
            "#priceblock_dealprice",
            "#corePrice_feature_div .a-price-whole",
        ):
            for el in soup.select(p_sel):
                p_txt = clean_text(el.get_text(" ", strip=True), 60).replace(",", "")
                mp = re.search(r"(\d+\.?\d*)", p_txt)
                if mp:
                    source_price = float(mp.group(1))
                    break
            if source_price is not None:
                break

        avail_txt = clean_text(soup.select_one("#availability").get_text(" ", strip=True), 200).lower() if soup.select_one("#availability") else ""
        in_stock = not any(x in avail_txt for x in ("currently unavailable", "out of stock", "غير متوفر"))

        # Bullets & description
        features = [
            clean_text(li.get_text(" ", strip=True), 600)
            for li in soup.select("#feature-bullets li span.a-list-item")
            if clean_text(li.get_text(" ", strip=True), 600)
        ]
        # Clean bullet Key: Value into specs too
        for feat in features:
            if ":" in feat and len(feat.split(":", 1)[0]) <= 40:
                fk, fv = feat.split(":", 1)
                if fk.strip() and fv.strip():
                    specs.setdefault(fk.strip(), fv.strip())

        desc_parts = [clean_text(el.get_text(" ", strip=True), 1500) for el in soup.select("#productDescription p, #aplus h3, #aplus h4, #aplus p")]
        desc_parts = [p for p in dict.fromkeys(desc_parts) if p]
        description_en = "\n".join(desc_parts) if desc_parts else "\n".join(features)

        # Variants (colors / sizes)
        variants = []
        for li in soup.select("#variation_color_name li"):
            img = li.select_one("img")
            label = clean_text((img.get("alt") if img else "") or li.get("title") or "", 100)
            v_asin = li.get("data-defaultasin") or li.get("data-csa-c-item-id") or ""
            label = re.sub(r"^Click to select\s+", "", label, flags=re.I).strip()
            if label:
                variants.append({"color": label, "asin": v_asin or None})

        # Model number extraction
        model_name = specs.get("Item model number") or specs.get("Model Name") or specs.get("Model") or title_en[:180]
        suggested_cat = map_batch2_category(title_en, breadcrumbs, dp_url)

        item = {
            "id": make_id("amazon_eg", asin),
            "source_site": "amazon_eg",
            "source_domain": "www.amazon.eg",
            "source_url": dp_url,
            "source_product_id": asin,
            "sku": asin,
            "model_name": str(model_name)[:200],
            "name_ar": title_en[:350],
            "name_en": title_en[:350],
            "brand": brand,
            "source_category": " > ".join(breadcrumbs)[:480] or ", ".join(asin_sources[asin]["sources"]),
            "source_categories": breadcrumbs[:10] if breadcrumbs else asin_sources[asin]["sources"],
            "suggested_category": suggested_cat,
            "source_price": source_price,
            "source_currency": "EGP",
            "source_in_stock": in_stock,
            "images": images,
            "description_ar": description_en[:8000],
            "description_en": description_en[:8000],
            "features": features[:35],
            "specs": specs,
            "variants": variants[:30],
            "extra_data": {
                "asin": asin,
                "discovery_sources": asin_sources[asin]["sources"],
                "aplus_images": aplus_imgs[:20],
                "byline": byline,
            },
        }
        cached_by_asin[asin] = item
        if idx % 10 == 0 or idx == len(pending_asins):
            with open(cache_path, "w", encoding="utf-8") as cf:
                json.dump(cached_by_asin, cf, ensure_ascii=False)
            print(f"  [{idx}/{len(pending_asins)}] {asin} ({brand}) | imgs={len(images)} | price={source_price} | {title_en[:45]}")

        time.sleep(random.uniform(0.9, 1.8))

    out = [cached_by_asin[a] for a in all_asins if a in cached_by_asin]
    # Also retain any extra cached ASINs if previously scraped
    seen_out = {x["source_product_id"] for x in out}
    for k, v in cached_by_asin.items():
        if k not in seen_out:
            out.append(v)

    save_site_json("amazon_eg", out)
    if bot_blocked_url:
        print(f"  [NOTICE] Amazon scraping stopped early due to anti-bot verification at: {bot_blocked_url}")
    return out


def main():
    parser = argparse.ArgumentParser()
    parser.add_argument("--sites", nargs="*", default=["eloroby", "etisal", "amazon_eg"])
    args = parser.parse_args()

    runners = {
        "eloroby": scrape_eloroby,
        "etisal": scrape_etisal,
        "amazon_eg": scrape_amazon_eg,
    }
    for s in args.sites:
        if s not in runners:
            print(f"[WARN] Unknown site: {s}")
            continue
        runners[s]()


if __name__ == "__main__":
    main()
