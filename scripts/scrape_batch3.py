#!/usr/bin/env python3
"""
Batch 3 supplier catalog scraper for JOE Store staging (`scraped_products`).
Scrapes full product details, ALL gallery images, categories, brands, features,
specifications, and variants across:
  - elshennawy (`https://www.elshennawy.com/`)
  - targetstoreg (`https://targetstoreg.com/collections/mobile-accessories`)
  - kimostore (`accessories`, `earphone-headphone`, `watch-accessories`)
  - vontx (`https://vontx.com/`)
  - juomla (`https://juomla.net/en`)
  - shiftstore (`https://shiftstore-eg.com/product-tag/plokama/`)
  - hardwaremarket (`mobile-accessories-egypt`, `headsets`)
  - handasia (`https://handasia.net/ar/accessories.html`)
  - three_egypt (`charging`, `cables`, `airpods`, `smart-watch`, `holders`, `audio-list`)
  - makerselectronics (`mobile-accessories/mobile-accessories-mobile-accessories`)
  - raneen (`mobiles/accessories`, `mobiles/wearable`)
  - 3rafoty (`https://www.3rafoty.com/` — staged safely so mixed homepage links don't pollute live catalog)

Outputs one JSON array per source site into `data/scraped_catalog/<site>.json`
compatible with `scripts/ingest_scraped_catalog.mjs`.
"""

import argparse
import html as html_lib
import json
import os
import re
import sys
import threading
import time
from concurrent.futures import ThreadPoolExecutor, as_completed
from urllib.parse import unquote, urljoin, urlparse

import requests
from bs4 import BeautifulSoup

SCRIPT_DIR = os.path.dirname(os.path.abspath(__file__))
if SCRIPT_DIR not in sys.path:
    sys.path.insert(0, SCRIPT_DIR)
if hasattr(sys.stdout, "reconfigure"):
    sys.stdout.reconfigure(encoding="utf-8", errors="replace")

from scrape_suppliers import (  # noqa: E402
    OUT_DIR,
    clean_text,
    dedupe_urls,
    fetch_with_retry,
    make_id,
    parse_html_bullets_and_specs,
)
from scrape_batch2 import (  # noqa: E402
    BROWSER_HEADERS,
    map_batch2_category,
    normalize_brand,
    save_site_json,
)
from import_direct_part_a import (  # noqa: E402
    parse_3rafoty_product,
    parse_elshennawy_product,
    parse_magento_product,
)

ALL_BATCH3_SITES = [
    "shiftstore",
    "hardwaremarket",
    "makerselectronics",
    "3rafoty",
    "elshennawy",
    "handasia",
    "raneen",
    "targetstoreg",
    "kimostore",
    "vontx",
    "juomla",
    "three_egypt",
]


def new_session() -> requests.Session:
    s = requests.Session()
    s.headers.update(BROWSER_HEADERS)
    return s


def make_scraped_record(
    *,
    source_site: str,
    source_domain: str,
    source_url: str,
    name_ar: str,
    name_en: str | None = None,
    brand: str = "Generic",
    source_product_id: str | None = None,
    sku: str | None = None,
    model_name: str | None = None,
    source_categories: list[str] | None = None,
    suggested_category: str | None = None,
    source_price: float | None = None,
    source_currency: str = "EGP",
    source_in_stock: bool = True,
    images: list[str] | None = None,
    description_ar: str = "",
    description_en: str = "",
    features: list[str] | None = None,
    specs: dict | None = None,
    variants: list[dict] | None = None,
    extra_data: dict | None = None,
) -> dict:
    cats = [clean_text(c, 100) for c in (source_categories or []) if clean_text(c, 100)]
    seen_c = []
    for c in cats:
        if c not in seen_c:
            seen_c.append(c)
    src_cat_str = " > ".join(seen_c)[:500]
    clean_imgs = dedupe_urls(images or [])[:40]
    clean_name_ar = clean_text(name_ar or name_en or "منتج", 350)
    clean_name_en = clean_text(name_en or clean_name_ar, 350)
    return {
        "id": make_id(source_site, source_url)[:140],
        "source_site": source_site,
        "source_domain": source_domain,
        "source_url": source_url[:1500],
        "source_product_id": clean_text(str(source_product_id or ""), 160) or None,
        "sku": clean_text(str(sku or ""), 140) or None,
        "model_name": clean_text(str(model_name or ""), 200) or None,
        "name_ar": clean_name_ar,
        "name_en": clean_name_en,
        "brand": normalize_brand(clean_name_ar, brand, seen_c, brand or "Generic")[:140],
        "source_category": src_cat_str,
        "source_categories": seen_c,
        "suggested_category": suggested_category or map_batch2_category(clean_name_ar, seen_c, source_url),
        "source_price": float(source_price) if source_price and float(source_price) > 0 else None,
        "source_currency": source_currency,
        "source_in_stock": bool(source_in_stock),
        "images": clean_imgs,
        "description_ar": (description_ar or clean_name_ar)[:8000],
        "description_en": (description_en or description_ar or clean_name_en)[:8000],
        "features": (features or [])[:35],
        "specs": specs or {},
        "variants": (variants or [])[:30],
        "extra_data": extra_data or {},
    }


# ==============================================================================
# 1. WOOCOMMERCE STORE API SCRAPER (shiftstore, hardwaremarket, makerselectronics)
# ==============================================================================
def collect_wc_descendant_ids(sess: requests.Session, base_url: str, root_ids: list[int]) -> list[int]:
    ids = set(root_ids)
    try:
        page = 1
        all_cats = []
        while page <= 10:
            r = fetch_with_retry(sess, f"{base_url}/wp-json/wc/store/v1/products/categories?per_page=100&page={page}", timeout=20)
            if not r or not r.ok:
                break
            arr = r.json()
            if not isinstance(arr, list) or not arr:
                break
            all_cats.extend(arr)
            if len(arr) < 100:
                break
            page += 1
        changed = True
        while changed:
            changed = False
            for c in all_cats:
                cid = c.get("id")
                pid = c.get("parent")
                if pid in ids and cid not in ids:
                    ids.add(cid)
                    changed = True
    except Exception:
        pass
    return sorted(ids)


def wc_product_to_record(p: dict, site_key: str, domain: str, fallback_brand: str = "Generic") -> dict | None:
    url = str(p.get("permalink") or "").strip()
    title = clean_text(html_lib.unescape(p.get("name") or ""), 350)
    if not url or not title:
        return None
    prices = p.get("prices") or {}
    minor = int(prices.get("currency_minor_unit") or 2)
    raw_p = prices.get("price") or prices.get("sale_price") or "0"
    raw_old = prices.get("regular_price") or "0"
    try:
        price = round(float(raw_p) / (10 ** minor), 2)
    except Exception:
        price = 0.0
    try:
        old_p = round(float(raw_old) / (10 ** minor), 2)
        if old_p <= price:
            old_p = None
    except Exception:
        old_p = None

    raw_imgs = [im.get("src") for im in (p.get("images") or []) if isinstance(im, dict) and im.get("src")]
    desc_html = "\n".join(filter(None, [p.get("short_description") or "", p.get("description") or ""]))
    desc_text, features, specs = parse_html_bullets_and_specs(desc_html)
    for attr in p.get("attributes") or []:
        k = clean_text(html_lib.unescape(attr.get("name") or ""), 80)
        v = ", ".join(clean_text(html_lib.unescape(t.get("name") or ""), 80) for t in (attr.get("terms") or []) if t.get("name"))
        if k and v:
            specs[k] = v

    cats = [clean_text(html_lib.unescape(c.get("name") or ""), 100) for c in (p.get("categories") or []) if c.get("name")]
    tags = [clean_text(html_lib.unescape(t.get("name") or ""), 100) for t in (p.get("tags") or []) if t.get("name")]
    brand_raw = specs.get("Brand") or specs.get("الماركة") or specs.get("العلامة التجارية") or ""
    brand = normalize_brand(title, brand_raw, cats + tags, fallback_brand)
    sku = clean_text(str(p.get("sku") or ""), 100) or None

    return make_scraped_record(
        source_site=site_key,
        source_domain=domain,
        source_url=url,
        name_ar=title,
        name_en=title,
        brand=brand,
        source_product_id=str(p.get("id") or ""),
        sku=sku,
        source_categories=cats + tags,
        suggested_category=map_batch2_category(title, cats + tags, url),
        source_price=price,
        source_currency=str(prices.get("currency_code") or "EGP"),
        source_in_stock=bool(p.get("is_in_stock", True)),
        images=raw_imgs,
        description_ar=desc_text or title,
        description_en=desc_text or title,
        features=features,
        specs=specs,
        extra_data={"compare_at_price": old_p} if old_p else {},
    )


def scrape_wc_filtered(
    *,
    site_key: str,
    base_url: str,
    domain: str,
    category_ids: list[int] | None = None,
    tag_ids: list[int] | None = None,
    fallback_brand: str = "Generic",
) -> list[dict]:
    print(f"\n=== Scraping WooCommerce `{site_key}` ({domain}) ===")
    sess = new_session()
    by_url: dict[str, dict] = {}

    queries: list[tuple[str, int]] = []
    if category_ids:
        expanded = collect_wc_descendant_ids(sess, base_url, category_ids)
        print(f"  Category IDs: {expanded}")
        queries.extend(("category", cid) for cid in expanded)
    if tag_ids:
        queries.extend(("tag", tid) for tid in tag_ids)

    for param, val in queries:
        page = 1
        while page <= 40:
            api = f"{base_url}/wp-json/wc/store/v1/products?{param}={val}&per_page=50&page={page}"
            r = fetch_with_retry(sess, api, timeout=25)
            if not r or not r.ok:
                break
            try:
                arr = r.json()
            except Exception:
                break
            if not isinstance(arr, list) or not arr:
                break
            added = 0
            for p in arr:
                rec = wc_product_to_record(p, site_key, domain, fallback_brand)
                if rec and rec["source_url"] not in by_url:
                    by_url[rec["source_url"]] = rec
                    added += 1
            print(f"  [{param}={val} p={page}] fetched {len(arr)} (+{added} new, total={len(by_url)})")
            if len(arr) < 50:
                break
            page += 1
            time.sleep(0.15)

    items = list(by_url.values())
    save_site_json(site_key, items)
    return items


# ==============================================================================
# 2. 3RAFOTY SCRAPER (homepage & shop products staged safely)
# ==============================================================================
def scrape_3rafoty() -> list[dict]:
    print("\n=== Scraping `3rafoty` (3rafoty.com) ===")
    sess = new_session()
    base = "https://www.3rafoty.com"
    seed_pages = [f"{base}/", f"{base}/shop/"]
    product_urls: dict[str, str] = {}

    visited_pages = set()
    queue = list(seed_pages)
    while queue and len(visited_pages) < 25:
        u = queue.pop(0)
        if u in visited_pages:
            continue
        visited_pages.add(u)
        r = fetch_with_retry(sess, u, timeout=25)
        if not r or not r.ok:
            continue
        sp = BeautifulSoup(r.text, "html.parser")
        for a in sp.select("a[href]"):
            href = urljoin(base, a.get("href") or "").split("#")[0].split("?")[0]
            if not href.startswith(base):
                continue
            if "/product/" in href:
                norm = href.rstrip("/") + "/"
                product_urls.setdefault(norm, norm)
            elif any(k in href for k in ("/shop", "/product-category", "/category", "/categories")) and href not in visited_pages:
                queue.append(href)

    urls = sorted(product_urls.keys())
    print(f"  Discovered {len(urls)} 3rafoty product URLs")
    results: list[dict] = []
    tl = threading.local()

    def fetch_one(purl: str) -> dict | None:
        if not hasattr(tl, "sess"):
            tl.sess = new_session()
        p = parse_3rafoty_product(tl.sess, purl)
        if not p or not p.get("name_ar") or p["name_ar"].strip().lower() == "simple fabric bags":
            return None
        return make_scraped_record(
            source_site="3rafoty",
            source_domain="3rafoty.com",
            source_url=purl,
            name_ar=p["name_ar"],
            name_en=p.get("name_en"),
            brand=p.get("brand") or "Generic",
            sku=p.get("sku"),
            suggested_category=p.get("category"),
            source_price=p.get("price"),
            source_in_stock=True,
            images=p.get("images") or [],
            description_ar=p.get("description_ar") or "",
            description_en=p.get("description_en") or "",
            features=p.get("features") or [],
            specs=p.get("specs") or {},
            extra_data={"compare_at_price": p.get("original_price")} if p.get("original_price") else {},
        )

    with ThreadPoolExecutor(max_workers=6) as ex:
        futs = [ex.submit(fetch_one, u) for u in urls]
        for idx, fut in enumerate(as_completed(futs), 1):
            rec = fut.result()
            if rec:
                results.append(rec)
            if idx % 25 == 0:
                print(f"  [3rafoty] {idx}/{len(urls)} processed ({len(results)} saved)")

    save_site_json("3rafoty", results)
    return results


# ==============================================================================
# 3. ELSHENNAWY SCRAPER (OpenCart)
# ==============================================================================
def scrape_elshennawy() -> list[dict]:
    print("\n=== Scraping `elshennawy` (elshennawy.com) ===")
    sess = new_session()
    base = "https://www.elshennawy.com"
    by_pid: dict[str, dict] = {}

    def extract_listing(html_text: str, cat_label: str = "") -> int:
        sp = BeautifulSoup(html_text, "html.parser")
        added = 0
        for a in sp.select("a[href*='route=product/product'][href*='product_id=']"):
            href = a.get("href") or ""
            m = re.search(r"product_id=(\d+)", href)
            if not m:
                continue
            pid = m.group(1)
            canon = f"{base}/index.php?route=product/product&product_id={pid}"
            entry = by_pid.get(pid)
            if not entry:
                by_pid[pid] = {
                    "url": canon,
                    "cats": [cat_label] if cat_label else [],
                }
                added += 1
            elif cat_label and cat_label not in entry["cats"]:
                entry["cats"].append(cat_label)
        return added

    # Pass A: Homepage + search pagination (limit=100)
    r_home = fetch_with_retry(sess, f"{base}/", timeout=25)
    cat_links: dict[str, str] = {}
    if r_home and r_home.ok:
        extract_listing(r_home.text, "")
        sp_h = BeautifulSoup(r_home.text, "html.parser")
        for a in sp_h.select("a[href*='route=product/category']"):
            href = urljoin(base, a.get("href") or "")
            label = clean_text(a.get_text(" ", strip=True), 80)
            if "path=" in href:
                cat_links.setdefault(href.split("&limit=")[0], label)

    for page in range(1, 35):
        url = f"{base}/index.php?route=product/search&search=%20&limit=100&page={page}"
        r = fetch_with_retry(sess, url, timeout=25)
        if not r or not r.ok:
            break
        added = extract_listing(r.text, "")
        print(f"  [search p={page}] +{added} products (total unique={len(by_pid)})")
        if f"page={page + 1}" not in r.text or added == 0:
            break

    # Pass B: Walk discovered category pages in parallel to pick up any unindexed category items
    print(f"  Walking {len(cat_links)} discovered categories on elshennawy in parallel...")
    cat_tl = threading.local()

    def scan_cat(item: tuple[str, str]):
        chref, clabel = item
        if not hasattr(cat_tl, "sess"):
            cat_tl.sess = new_session()
        found = []
        for page in range(1, 10):
            sep = "&" if "?" in chref else "?"
            url = f"{chref}{sep}limit=100&page={page}"
            r = fetch_with_retry(cat_tl.sess, url, timeout=18)
            if not r or not r.ok:
                break
            sp = BeautifulSoup(r.text, "html.parser")
            links = sp.select("a[href*='route=product/product'][href*='product_id=']")
            if not links:
                break
            page_ids = []
            for a in links:
                m = re.search(r"product_id=(\d+)", a.get("href") or "")
                if m:
                    page_ids.append(m.group(1))
            found.extend(page_ids)
            if len(set(page_ids)) < 20 or f"page={page + 1}" not in r.text:
                break
        return clabel, found

    with ThreadPoolExecutor(max_workers=8) as ex:
        for clabel, pids in ex.map(scan_cat, list(cat_links.items())[:80]):
            for pid in pids:
                canon = f"{base}/index.php?route=product/product&product_id={pid}"
                entry = by_pid.get(pid)
                if not entry:
                    by_pid[pid] = {"url": canon, "cats": [clabel] if clabel else []}
                elif clabel and clabel not in entry["cats"]:
                    entry["cats"].append(clabel)

    # Ensure part-A item 2247 is included
    by_pid.setdefault("2247", {"url": f"{base}/index.php?route=product/product&product_id=2247", "cats": ["شواحن"]})

    targets = list(by_pid.items())
    print(f"  Total unique elshennawy product IDs discovered: {len(targets)}. Fetching full galleries...")
    results: list[dict] = []
    tl = threading.local()

    def fetch_one(entry: tuple[str, dict]) -> dict | None:
        pid, info = entry
        if not hasattr(tl, "sess"):
            tl.sess = new_session()
        p = parse_elshennawy_product(tl.sess, info["url"])
        if not p or not p.get("name_ar"):
            return None
        cats = info.get("cats") or []
        return make_scraped_record(
            source_site="elshennawy",
            source_domain="elshennawy.com",
            source_url=info["url"],
            name_ar=p["name_ar"],
            name_en=p.get("name_en"),
            brand=p.get("brand") or "Generic",
            source_product_id=pid,
            sku=p.get("sku"),
            source_categories=cats,
            suggested_category=map_batch2_category(p["name_ar"], cats, info["url"]),
            source_price=p.get("price"),
            source_in_stock=True,
            images=p.get("images") or [],
            description_ar=p.get("description_ar") or "",
            description_en=p.get("description_en") or "",
            features=p.get("features") or [],
            specs=p.get("specs") or {},
            extra_data={"compare_at_price": p.get("original_price")} if p.get("original_price") else {},
        )

    lock = threading.Lock()
    with ThreadPoolExecutor(max_workers=8) as ex:
        futs = [ex.submit(fetch_one, t) for t in targets]
        for idx, fut in enumerate(as_completed(futs), 1):
            rec = fut.result()
            if rec:
                with lock:
                    results.append(rec)
            if idx % 100 == 0 or idx == len(targets):
                print(f"  [elshennawy] {idx}/{len(targets)} processed ({len(results)} saved)")
                if idx % 200 == 0:
                    with lock:
                        save_site_json("elshennawy", list(results))

    save_site_json("elshennawy", results)
    return results


# ==============================================================================
# 4. MAGENTO 2 LISTING COLLECTOR & DETAIL FETCHER (handasia, raneen)
# ==============================================================================
def scrape_magento_site(
    *,
    site_key: str,
    domain: str,
    category_urls: list[tuple[str, str]],
    max_pages_per_cat: int = 120,
    max_workers: int = 8,
    request_delay: float = 0.0,
    cards_only: bool = False,
) -> list[dict]:
    print(f"\n=== Scraping Magento `{site_key}` ({domain}) ===")
    sess = requests.Session() if site_key == "raneen" else new_session()
    if site_key == "raneen":
        sess.headers.update({"User-Agent": BROWSER_HEADERS["User-Agent"]})
    cards: dict[str, dict] = {}
    cards_cache = os.path.join(OUT_DIR, f"_cards_{site_key}.json")

    if os.path.exists(cards_cache):
        with open(cards_cache, "r", encoding="utf-8") as cf:
            cards = json.load(cf)
        print(f"  Loaded {len(cards)} cached cards from {cards_cache}")
    else:
        for cat_url, cat_label in category_urls:
            seen_urls_in_cat = set()
            for page in range(1, max_pages_per_cat + 1):
                if request_delay > 0:
                    time.sleep(request_delay)
                sep = "&" if "?" in cat_url else "?"
                page_url = cat_url if page == 1 else f"{cat_url}{sep}p={page}"
                r = fetch_with_retry(sess, page_url, timeout=25)
                if not r:
                    print(f"  [WARN] Null response on {page_url}")
                    break
                if r.status_code == 429:
                    print(f"  [WARN] HTTP 429 on {page_url} (Retry-After={r.headers.get('Retry-After')})")
                    break
                if not r.ok:
                    print(f"  [WARN] HTTP {r.status_code} on {page_url}")
                    break
                idx_main = r.text.find("<main")
                end_main = r.text.find("</main>", idx_main) + 7 if idx_main != -1 else -1
                html_slice = r.text[idx_main:end_main] if (idx_main != -1 and end_main > idx_main) else r.text
                sp = BeautifulSoup(html_slice, "html.parser")
                items = sp.select("li.product-item, .product-item-info, .products-grid .item")
                if not items:
                    break
                added_this_page = 0
                for card in items:
                    a = card.select_one("a.product-item-link, a.product-item-photo")
                    if not a or not a.get("href"):
                        continue
                    purl = a.get("href").split("?")[0].split("#")[0].strip()
                    if not purl or "/customer/" in purl or "/checkout/" in purl:
                        continue
                    if purl in seen_urls_in_cat:
                        continue
                    seen_urls_in_cat.add(purl)
                    added_this_page += 1
                    title_el = card.select_one("a.product-item-link, .product-item-name a")
                    ctitle = clean_text(title_el.get_text(" ", strip=True) if title_el else "", 350)
                    cimg_el = card.select_one("img.product-image-photo, img")
                    cimg = (cimg_el.get("data-src") or cimg_el.get("src") or "") if cimg_el else ""
                    m_p = re.search(r'data-price-amount="([\d.]+)"', str(card))
                    cprice = float(m_p.group(1)) if m_p else 0.0

                    existing = cards.get(purl)
                    if not existing:
                        cards[purl] = {
                            "url": purl,
                            "title": ctitle,
                            "img": cimg,
                            "price": cprice,
                            "cats": [cat_label],
                        }
                    else:
                        if cat_label not in existing["cats"]:
                            existing["cats"].append(cat_label)
                if page % 10 == 0 or page == 1 or added_this_page == 0:
                    print(f"  [{cat_label} p={page}] +{added_this_page} cards (unique={len(cards)})")
                if added_this_page == 0:
                    break
                has_next = sp.select_one("a.action.next, li.pages-item-next a, a[rel='next']")
                if not has_next:
                    break
        os.makedirs(OUT_DIR, exist_ok=True)
        with open(cards_cache, "w", encoding="utf-8") as cf:
            json.dump(cards, cf, ensure_ascii=False)

    targets = list(cards.values())
    if cards_only:
        print(f"  Converting {len(targets)} cached cards for `{site_key}` without detail hammering...")
        results = []
        for card in targets:
            title = card.get("title") or ""
            if not title:
                continue
            slug_sku = card["url"].rstrip("/").split("/")[-1].upper()[:80]
            imgs = [card["img"]] if card.get("img") else []
            cats = card.get("cats") or []
            results.append(
                make_scraped_record(
                    source_site=site_key,
                    source_domain=domain,
                    source_url=card["url"],
                    name_ar=title,
                    name_en=title,
                    brand=normalize_brand(title, "", cats, "Generic"),
                    sku=slug_sku,
                    source_categories=cats,
                    suggested_category=map_batch2_category(title, cats, card["url"]),
                    source_price=card.get("price") or 0,
                    source_in_stock=True,
                    images=imgs,
                    description_ar=title,
                    description_en=title,
                    features=[],
                    specs={},
                )
            )
        save_site_json(site_key, results)
        return results

    print(f"  Discovered {len(targets)} unique {site_key} URLs. Fetching full product galleries...")
    results: list[dict] = []
    lock = threading.Lock()
    tl = threading.local()

    def fetch_one(card: dict) -> dict | None:
        if not hasattr(tl, "sess"):
            tl.sess = requests.Session() if site_key == "raneen" else new_session()
            if site_key == "raneen":
                tl.sess.headers.update({"User-Agent": BROWSER_HEADERS["User-Agent"]})
        if request_delay > 0:
            time.sleep(request_delay)
        p = parse_magento_product(tl.sess, card["url"])
        title = (p.get("name_ar") if p else "") or card.get("title") or ""
        if not title:
            return None
        imgs = (p.get("images") if p else []) or ([card["img"]] if card.get("img") else [])
        price = (p.get("price") if p else 0) or card.get("price") or 0
        cats = card.get("cats") or []
        return make_scraped_record(
            source_site=site_key,
            source_domain=domain,
            source_url=card["url"],
            name_ar=title,
            name_en=(p.get("name_en") if p else "") or title,
            brand=(p.get("brand") if p else "") or "Generic",
            sku=(p.get("sku") if p else None),
            source_categories=cats,
            suggested_category=map_batch2_category(title, cats, card["url"]),
            source_price=price,
            source_in_stock=True,
            images=imgs,
            description_ar=(p.get("description_ar") if p else "") or title,
            description_en=(p.get("description_en") if p else "") or title,
            features=(p.get("features") if p else []) or [],
            specs=(p.get("specs") if p else {}) or {},
        )

    with ThreadPoolExecutor(max_workers=max_workers) as ex:
        futs = [ex.submit(fetch_one, c) for c in targets]
        for idx, fut in enumerate(as_completed(futs), 1):
            rec = fut.result()
            if rec:
                with lock:
                    results.append(rec)
            if idx % 100 == 0 or idx == len(targets):
                print(f"  [{site_key}] {idx}/{len(targets)} processed ({len(results)} saved)")
                if idx % 300 == 0:
                    with lock:
                        save_site_json(site_key, list(results))

    save_site_json(site_key, results)
    return results


# ==============================================================================
# 5. SHOPIFY PAGINATED COLLECTION / CATALOG SCRAPER
# ==============================================================================
def shopify_fetch_paginated_json(sess: requests.Session, api_base: str) -> list[dict]:
    items = []
    for page in range(1, 30):
        sep = "&" if "?" in api_base else "?"
        url = f"{api_base}{sep}limit=250&page={page}"
        arr = None
        for attempt in range(4):
            time.sleep(2.6)
            r = sess.get(url, timeout=25)
            if r.status_code == 429:
                wait = int(float(r.headers.get("Retry-After", 60) or 60)) + 4 + (attempt * 4)
                print(f"    [429] Shopify rate limit on {url[:65]}, sleeping {wait}s...")
                time.sleep(min(wait, 80))
                continue
            if r.status_code == 200:
                try:
                    data = r.json()
                    arr = data.get("products") if isinstance(data, dict) else []
                except Exception:
                    arr = []
            break
        if not arr:
            break
        items.extend(arr)
        print(f"    -> p={page}: {len(arr)} products (cumulative {len(items)})")
        if len(arr) < 250:
            break
    return items


def shopify_raw_to_record(p: dict, site_key: str, base_url: str, domain: str, col_label: str = "", url_prefix: str = "") -> dict | None:
    handle = str(p.get("handle") or "").strip()
    title = clean_text(p.get("title") or "", 350)
    if not handle or not title:
        return None
    purl = f"{base_url}{url_prefix}/products/{handle}"
    variants = p.get("variants") or []
    v0 = variants[0] if variants else {}
    try:
        price = float(v0.get("price") or 0)
    except Exception:
        price = 0.0
    try:
        old_p = float(v0.get("compare_at_price") or 0) or None
        if old_p and old_p <= price:
            old_p = None
    except Exception:
        old_p = None

    raw_imgs = [
        (im.get("src") if isinstance(im, dict) else im)
        for im in (p.get("images") or [])
        if (isinstance(im, dict) and im.get("src")) or (isinstance(im, str) and im.strip())
    ]
    desc_text, features, specs = parse_html_bullets_and_specs(p.get("body_html") or "")
    vendor = clean_text(p.get("vendor") or "", 100)
    ptype = clean_text(p.get("product_type") or "", 100)
    raw_tags = p.get("tags") or []
    if isinstance(raw_tags, str):
        raw_tags = raw_tags.split(",")
    tags = [clean_text(t, 80) for t in raw_tags if clean_text(t, 80)]
    cats = [c for c in [col_label, ptype, *tags[:6]] if c]
    sku = clean_text(str(v0.get("sku") or handle.upper()), 100)
    in_stock = any(v.get("available", True) for v in variants) if variants else True

    variant_rows = []
    for v in variants[:20]:
        vt = clean_text(str(v.get("title") or ""), 80)
        if vt and vt.lower() != "default title":
            variant_rows.append({"title": vt, "price": v.get("price"), "sku": v.get("sku"), "available": v.get("available", True)})

    return make_scraped_record(
        source_site=site_key,
        source_domain=domain,
        source_url=purl,
        name_ar=title,
        name_en=title,
        brand=normalize_brand(title, vendor, cats, vendor or "Generic"),
        source_product_id=str(p.get("id") or ""),
        sku=sku,
        source_categories=cats,
        suggested_category=map_batch2_category(title, cats, purl),
        source_price=price,
        source_currency="EGP",
        source_in_stock=in_stock,
        images=raw_imgs,
        description_ar=desc_text or title,
        description_en=desc_text or title,
        features=features,
        specs=specs,
        variants=variant_rows,
        extra_data={"compare_at_price": old_p} if old_p else {},
    )


def scrape_shopify_site(
    *,
    site_key: str,
    base_url: str,
    domain: str,
    collections: list[tuple[str, str]] | None = None,
    url_prefix: str = "",
) -> list[dict]:
    print(f"\n=== Scraping Shopify `{site_key}` ({domain}) ===")
    raw_cache_path = os.path.join(OUT_DIR, f"_raw_shopify_{site_key}.json")
    by_url: dict[str, dict] = {}

    if os.path.exists(raw_cache_path):
        print(f"  Using pre-fetched raw Shopify cache: {raw_cache_path}")
        with open(raw_cache_path, "r", encoding="utf-8") as f:
            cached_items = json.load(f)
        for rp in cached_items:
            col_label = clean_text(str(rp.get("__col_label") or ""), 80)
            rec = shopify_raw_to_record(rp, site_key, base_url, domain, col_label, url_prefix)
            if rec:
                if rec["source_url"] not in by_url:
                    by_url[rec["source_url"]] = rec
                else:
                    for c in rec["source_categories"]:
                        if c not in by_url[rec["source_url"]]["source_categories"]:
                            by_url[rec["source_url"]]["source_categories"].append(c)
        items = list(by_url.values())
        save_site_json(site_key, items)
        return items

    sess = new_session()

    endpoints = (
        [(f"{base_url}/collections/{slug}/products.json", label) for slug, label in collections]
        if collections
        else [(f"{base_url}{url_prefix}/products.json", domain)]
    )

    for ep, label in endpoints:
        print(f"  Fetching {ep}")
        raw_items = shopify_fetch_paginated_json(sess, ep)
        for rp in raw_items:
            rec = shopify_raw_to_record(rp, site_key, base_url, domain, label, url_prefix)
            if rec:
                if rec["source_url"] not in by_url:
                    by_url[rec["source_url"]] = rec
                else:
                    for c in rec["source_categories"]:
                        if c not in by_url[rec["source_url"]]["source_categories"]:
                            by_url[rec["source_url"]]["source_categories"].append(c)

    items = list(by_url.values())
    save_site_json(site_key, items)
    return items


def run_site(site: str):
    if site == "shiftstore":
        scrape_wc_filtered(site_key="shiftstore", base_url="https://shiftstore-eg.com", domain="shiftstore-eg.com/product-tag/plokama", tag_ids=[2213], fallback_brand="Plokama")
    elif site == "hardwaremarket":
        scrape_wc_filtered(site_key="hardwaremarket", base_url="https://hardwaremarket.net", domain="hardwaremarket.net", category_ids=[4395, 39])
    elif site == "makerselectronics":
        scrape_wc_filtered(site_key="makerselectronics", base_url="https://makerselectronics.com", domain="makerselectronics.com", category_ids=[28361])
    elif site == "3rafoty":
        scrape_3rafoty()
    elif site == "elshennawy":
        scrape_elshennawy()
    elif site == "handasia":
        scrape_magento_site(site_key="handasia", domain="handasia.net/ar/accessories.html", category_urls=[("https://handasia.net/ar/accessories.html", "إكسسوارات هندسية")], max_pages_per_cat=40, max_workers=8)
    elif site == "raneen":
        scrape_magento_site(
            site_key="raneen",
            domain="raneen.com",
            category_urls=[
                ("https://www.raneen.com/ar/mobiles/accessories", "إكسسوارات الموبايل"),
                ("https://www.raneen.com/ar/mobiles/wearable", "الأجهزة القابلة للارتداء"),
            ],
            max_pages_per_cat=120,
            max_workers=3,
            request_delay=0.35,
            cards_only=CARDS_ONLY_MODE,
        )
    elif site == "targetstoreg":
        scrape_shopify_site(site_key="targetstoreg", base_url="https://targetstoreg.com", domain="targetstoreg.com/collections/mobile-accessories", collections=[("mobile-accessories", "Mobile Accessories")])
    elif site == "kimostore":
        scrape_shopify_site(
            site_key="kimostore",
            base_url="https://kimostore.net",
            domain="kimostore.net",
            collections=[("accessories", "Accessories"), ("earphone-headphone", "Earphone & Headphone"), ("watch-accessories", "Watch Accessories")],
        )
    elif site == "vontx":
        scrape_shopify_site(site_key="vontx", base_url="https://vontx.com", domain="vontx.com", collections=None)
    elif site == "juomla":
        scrape_shopify_site(site_key="juomla", base_url="https://juomla.net", domain="juomla.net/en", collections=None, url_prefix="/en")
    elif site == "three_egypt":
        scrape_shopify_site(
            site_key="three_egypt",
            base_url="https://three-egypt.com",
            domain="three-egypt.com",
            collections=[
                ("charging", "Charging"),
                ("cables", "Cables"),
                ("airpods", "Airpods & Audio"),
                ("smart-watch", "Smart Watch"),
                ("holders", "Holders"),
                ("audio-list", "Audio List"),
            ],
        )


CARDS_ONLY_MODE = False


def main():
    global CARDS_ONLY_MODE
    ap = argparse.ArgumentParser(description="JOE Store Batch 3 Catalog Scraper")
    ap.add_argument("--sites", nargs="*", default=ALL_BATCH3_SITES, help="Subset of sites to scrape")
    ap.add_argument("--cards-only", action="store_true", help="Build Magento records directly from cached listing cards without detail hammering")
    args = ap.parse_args()
    CARDS_ONLY_MODE = bool(args.cards_only)

    sites = [s for s in args.sites if s in ALL_BATCH3_SITES]
    print(f"Batch 3 scraper starting for: {sites}")
    for s in sites:
        try:
            run_site(s)
        except Exception as e:
            print(f"[ERR] Site {s} failed: {e}")


if __name__ == "__main__":
    main()
