<div align="center">
  <img src="https://img.shields.io/badge/Language-English_(Default)-0F172A?style=for-the-badge" alt="English" />
  <a href="./ADVANCED_FEATURES.ar.md">
    <img src="https://img.shields.io/badge/Read_in-Arabic_%D8%A7%D9%84%D8%B9%D8%B1%D8%A8%D9%8A%D8%A9-22C55E?style=for-the-badge" alt="Arabic Version" />
  </a>
  <br />
  <sub><strong>English</strong> · <a href="./ADVANCED_FEATURES.ar.md">العربية</a></sub>
</div>

---

<p align="center">
  <img src="assets/features-header.svg" alt="JOE Store — 14 Signature Platform Features Beyond a Store" width="100%" />
</p>

<p align="center">
  <a href="../README.md"><img src="https://img.shields.io/badge/%E2%AC%85_Back_to-JOE_Store_README-0F1626?style=for-the-badge&logoColor=FBBF24" alt="Back to README" /></a>
  <img src="https://img.shields.io/badge/Custom_Systems-14_Modules-8B5CF6?style=for-the-badge" alt="14 Modules" />
  <img src="https://img.shields.io/badge/NLP_Search-9_Stages-3B82F6?style=for-the-badge" alt="9 Stages" />
  <img src="https://img.shields.io/badge/Anti--AI_Shield-NOAI_Active-F43F5E?style=for-the-badge" alt="NOAI Shield" />
  <img src="https://img.shields.io/badge/Thermal_Print-Zero--Polling_SSE-D7542B?style=for-the-badge" alt="Zero Polling Print" />
</p>

> **Dedicated guide in [JOE Store](../README.md) documentation** — catalogs all **14 signature engineering systems and tools** built into the platform, far beyond a traditional e-commerce storefront.

---

## Quick Index

| # | Signature System | Core Tech |
| :-: | :--- | :--- |
| 1 | [Bilingual Hybrid NLP Search Engine](#1-bilingual-hybrid-nlp-search-engine) | Pure TS ML · TF-IDF · NB/Rocchio |
| 2 | [Zero-Polling Automatic Thermal Print Station](#2-zero-polling-automatic-thermal-print-station) | Upstash Redis SSE · Windows Agent |
| 3 | [Mobile Camera Scanner (QR / Barcode / OCR)](#3-mobile-camera-scanner-qr--barcode--ocr) | `BarcodeDetector` · `jsQR` · `tesseract.js` |
| 4 | [Internal GS1-20 Barcode Generator & Labels](#4-internal-gs1-20-barcode-generator--labels) | EAN-13 Prefix `20` · SVG Thermal |
| 5 | [Voice Screen Finder & Visual Cover Guide](#5-voice-screen-finder--visual-cover-guide) | Web Speech `ar-EG` · 113 Covers / 192 Models |
| 6 | [Marketplace / Amazon-Ready ZIP Product Export](#6-marketplace--amazon-ready-zip-product-export) | `fflate` · WebP→JPEG · Manifest |
| 7 | [Anti-Scraping & Anti-AI Crawler Shield](#7-anti-scraping--anti-ai-crawler-shield) | Edge Middleware · `X-Joe-Proof` · `noai` |
| 8 | [Deferred Secure Checkout & Smart Deposits (Paymob)](#8-deferred-secure-checkout--smart-deposits) | Deferred Checkout · HMAC · Idempotency |
| 9 | [Loyalty Points & Rewards Ledger](#9-loyalty-points--rewards-ledger) | Atomic Ledger · Expiry · Server Caps |
| 10 | [Interactive 27-Governorate Delivery Map](#10-interactive-27-governorate-delivery-map) | Leaflet · OpenStreetMap · 27 Governorates |
| 11 | [4-Theme Brand Studio + Live Preview](#11-4-theme-brand-studio--live-preview) | CSS Tokens · Dynamic Logos · `?theme=` |
| 12 | [Smart Marketing & Privacy Compliance (CAPI & DSAR)](#12-smart-marketing--privacy-compliance-capi--dsar) | Meta CAPI · Ad Feeds · Consent Gate |
| 13 | [Automated WhatsApp CRM + Offline-Aware PWA](#13-automated-whatsapp-crm--offline-aware-pwa) | 8 Auto Triggers · Service Worker + IDB |
| 14 | [Local Catalog Prep & Automation Pipeline](#14-local-catalog-prep--automation-pipeline) | RapidOCR · Excel `2,233` SKUs · `sharp` |

---

## 1. Bilingual Hybrid NLP Search Engine

Implemented purely in TypeScript inside [`src/utils/nlpSearch/`](../src/utils/nlpSearch/engine.ts) with **zero external search server**, powering the storefront, Admin Dashboard, and server API / AI Agent:

| Stage | Module | Role |
| :-: | :--- | :--- |
| **0** | `keyboardLayout.ts` | Repairs flipped AR↔EN keyboard typing (e.g., `hdt,k` → `ايفون` and vice versa) |
| **1** | `intentParser.ts` | Regex intent extraction: max budget, cheapest, highest, deals-only, in-stock-only |
| **2** | `preprocessing.ts` | Arabic/English normalization, stop-word removal, stemming, and subwords |
| **3** | `editDistance.ts` | Typo tolerance via DP edit distance and phonetic skeletons |
| **4** | `layer1Bilingual.ts` + `bilingualLexicon.ts` | Bilingual AR↔EN synonym bridge and 3-char prefix recovery |
| **5** | `cooccurrenceLsa.ts` | Co-occurrence expansion (±4-token window) and cosine scoring |
| **6** | `classifier.ts` | Category prediction via Multinomial Naive Bayes + Rocchio centroids |
| **7** | `engine.ts` | Sparse inverted `Sublinear Log TF-IDF` index (1–2 word n-grams + 3–5 char n-grams) + SKU/model/numeric boosts |
| **8** | `engine.ts` | Out-of-domain (OOD) rejection gate + exact substring boost in `adminMode` |

> Covered by [`tests/nlp-search.test.mjs`](../tests/nlp-search.test.mjs).

---

## 2. Zero-Polling Automatic Thermal Print Station

Prints waybills and invoices **automatically the instant an order is confirmed or paid** — **without waking Neon PostgreSQL via polling loops!**

- **Push Notification ([`server/printPush.js`](../server/printPush.js)):** Uses **Upstash Redis REST Pub/Sub** (`joe:print_orders` + SSE `/subscribe`) or an optional webhook (`PRINT_PUSH_WEBHOOK_URL`) to wake the branch printer immediately, clearing `joe:print_dirty` once drained.
- **Windows Print Agent ([`scripts/branch_print_agent.mjs`](../scripts/branch_print_agent.mjs) · `تشغيل_طابعة_الفواتير.bat`):**
  - Supports `label_100x150`, `receipt_80`, `receipt_72`, `receipt_58`, `a4`, and `custom` formats.
  - Modes: **`combined`**, **`waybill`**, or **`invoice`**.
  - Renders store logo, **tax QR** (store name, invoice, order, CR, tax ID, VAT, total), remaining cash after deposit, and courier notes.
- **Browser Print Station:** `FulfillmentPanel.tsx` also supports live browser printing with an audible chime.

---

## 3. Mobile Camera Scanner (QR / Barcode / OCR)

Inside [`src/components/admin/MobileScannerModal.tsx`](../src/components/admin/MobileScannerModal.tsx) — turns any staff phone into an inventory scanner with zero extra hardware:

- **3-Layer Decoding Pipeline:**
  1. Native `BarcodeDetector` (`qr_code`, `ean_13`, `ean_8`, `upc_a`, `upc_e`, `code_128`, `code_39`, `itf`).
  2. Pure-JS `jsQR` fallback (including inverted-color pass for worn labels).
  3. **OCR via `tesseract.js`** to extract codes from faded/cropped labels, normalizing Arabic-Indic digits (`٠-٩`) to Western numerals.
- Supports **torch toggle**, **image upload**, and **haptic confirmation (`navigator.vibrate`)**.

---

## 4. Internal GS1-20 Barcode Generator & Labels

Inside [`src/utils/barcodeGenerator.ts`](../src/utils/barcodeGenerator.ts):

- Generates valid internal **EAN-13 barcodes using reserved GS1 prefix `20`**, eliminating collisions with manufacturer barcodes (`694...`, `622...`, `880...`).
- Computes/verifies check digits and `L/G/R` parity patterns to output crisp **vector SVGs**.
- Exports print-ready sheets for **`50×25mm` thermal rolls** or **`A4` label grids**.

---

## 5. Voice Screen Finder & Visual Cover Guide

- **Screen Finder ([`ScreenFinder.tsx`](../src/pages/admin/ScreenFinder.tsx)):** **56 boxes / 192 phone models** with **Egyptian Arabic voice search (`SpeechRecognition: ar-EG`)**, model-vs-box toggle, shelf locations, favorites, DB-persisted additions, and CSV export.
- **Cover Finder ([`CoverFinder.tsx`](../src/pages/admin/CoverFinder.tsx)):** **113 indexed images** (640px WebP thumbnails + 1920px full view), brand/design/review filters, shared staff edits (`cover_catalog_overrides`), manual additions, and CSV export.
- See [`docs/COVERS_AND_ACCESS.md`](COVERS_AND_ACCESS.md) and [`docs/STORE_EXPANSION.md`](STORE_EXPANSION.md).

---

## 6. Marketplace / Amazon-Ready ZIP Product Export

Inside [`src/utils/productExportZip.ts`](../src/utils/productExportZip.ts):

- One click from the products table packages an item into a **compressed ZIP (`fflate`)** containing:
  - All gallery and banner images (Windows-safe filenames avoiding reserved names like `CON/PRN/AUX`).
  - Optional **WebP → JPEG conversion** for external marketplace upload compatibility.
  - Bilingual `details.txt` including **Amazon condition-mapping hints** (`New`, `Used - Like New`, `Used - Good`) and `manifest.json`.

---

## 7. Anti-Scraping & Anti-AI Crawler Shield

Inside [`middleware.js`](../middleware.js) and [`lib/botShield.js`](../lib/botShield.js):

- Injects anti-training headers: `X-Robots-Tag: noai, noimageai` and `TDM-Reservation: 1`.
- Blocks known AI crawlers (`GPTBot`, `ClaudeBot`, `Google-Extended`, `PerplexityBot`, `CCBot`, `Bytespider`, etc.) and scrapers (`curl`, `python-requests`, `Playwright`, `Selenium`, `Scrapy`, etc.).
- **Selective Allowlist** for legitimate search/social crawlers (`Googlebot`, `Bingbot`, `WhatsApp`, `FacebookExternalHit`, `FacebookCatalog`) so SEO, rich link previews, and ad feeds stay healthy.
- **Signed Browser Proof (`X-Joe-Proof`):** `FNV-1a` + nonce blocks spoofed `User-Agent` scripts from hitting `/api/store` and protects `/meta-feed.csv|xml` from unauthorized scraping.

---

## 8. Deferred Secure Checkout & Smart Deposits

Inside [`server/paymentGateway.ts`](../server/paymentGateway.ts), [`server/pricing.ts`](../server/pricing.ts), and [`server/orderWrites.ts`](../server/orderWrites.ts):

- **Server-Authoritative Pricing:** Product prices, coupons, and governorate shipping fees are always recomputed from PostgreSQL.
- **Deferred Creation (`pending_checkouts`):** Orders are only created, stock decremented, and notifications dispatched after a **verified Paymob HMAC-SHA256 callback** confirms the exact paid amount.
- **`idempotency_key` Protection:** Prevents duplicate orders and double charges.
- **Payment Attempts Panel (`PaymentAttemptsPanel.tsx`):** Surfaces failed/pending Paymob attempts and exact reasons.
- **Smart Deposits (`DepositSettingsCard.tsx`):** Supports fixed, percentage, or shipping-fee deposit modes plus `allow_cod` toggle.

---

## 9. Loyalty Points & Rewards Ledger

Inside [`lib/points.js`](../lib/points.js) and [`src/pages/PointsPage.tsx`](../src/pages/PointsPage.tsx):

- Independent `loyalty_points_ledger` supporting **point expiration** (`remaining_points` + `expires_at`).
- Unique index (`idx_loyalty_unique_claim`) prevents double-claiming bonuses.
- **Earning Sources:** Welcome bonus + optional coupon, spend-based points per 100 EGP, and approved-review bonuses.
- **Server-Safe Redemption:** `calculateServerPointsRedemption` enforces minimum balance, point value, and maximum order-discount percentage.

---

## 10. Interactive 27-Governorate Delivery Map

Inside [`src/components/LocationPickerMap.tsx`](../src/components/LocationPickerMap.tsx), [`src/utils/egyptLocation.ts`](../src/utils/egyptLocation.ts), and [`src/components/DetailedAddressFields.tsx`](../src/components/DetailedAddressFields.tsx):

- **Leaflet + OpenStreetMap** map with draggable pin and GPS locate button covering **all 27 Egyptian governorates**.
- Structured delivery payload (`__joeDelivery: 1`) capturing street, building, floor, apartment, landmark, postal code, map link, and courier instructions with backwards compatibility for plain notes.

---

## 11. 4-Theme Brand Studio + Live Preview

Inside [`src/utils/storeThemes.ts`](../src/utils/storeThemes.ts) and [`src/themes.css`](../src/themes.css) (visual previews in [README](../README.md)):

- **4 complete identities** (`royal_gold`, `monochrome_noir`, `vanilla_espresso`, `vanilla_espresso_gold`), each with Light & Dark modes, custom logos (`public/logos/`), macro-leather / Spot-UV / 24K metallic styling.
- **Session Preview via URL:** Append `?theme=monochrome_noir` (or any theme ID) to preview locally; `?theme=reset` restores the active store theme.

---

## 12. Smart Marketing & Privacy Compliance (CAPI & DSAR)

- **Server-Side Meta Conversions API ([`server/metaCapi.ts`](../server/metaCapi.ts)):** Sends `Purchase`, `InitiateCheckout`, and `ViewContent` with **SHA-256** hashed email/phone/city and `fbp/fbc`.
- **Dynamic Ad Feeds ([`server/feeds.js`](../server/feeds.js)):** `/meta-feed.csv`, `/meta-feed.xml` (Google Shopping / Meta Catalog with `mpn`, `gtin`, `new`/`used`), and image-enriched `/sitemap.xml`.
- **UTM Ad Link Builder & Social Post Links** (`src/utils/adLinks.ts`).
- **Privacy & Legal Compliance:**
  - **Strict Cookie Consent Gate (`CookieBanner.tsx`):** Meta Pixel, GA4, Web Vitals, and visitor tracking wait for explicit consent.
  - **Decoupled Optional Consents:** Terms/Privacy are separated from WhatsApp marketing, AI personalization, and age confirmation.
  - **DSAR Rights:** JSON data export (`exportMyData`), one-click consent withdrawal, anonymizing account deletion (`deleteUser`), and 48-hour breach reporting (`data_breach_reports`).

---

## 13. Automated WhatsApp CRM + Offline-Aware PWA

- **WhatsApp CRM ([`server/whatsappCrm.ts`](../server/whatsappCrm.ts)):** 8 independent automated triggers, customizable variable templates, one-tap confirmation link (`customer_wa_link`), and durable `background_jobs` dispatch (plus full conversational AI via [WhatsApp AI Sales Agent](WHATSAPP_AI_SALES_AGENT.md)).
- **Offline-Aware Installable PWA:** Generated at build time via `scripts/build_pwa.mjs` with a public catalog snapshot in **IndexedDB** that strips private fields and disables checkout/admin writes offline (see [`docs/INSTALL_AND_OFFLINE.md`](INSTALL_AND_OFFLINE.md)).

---

## 14. Local Catalog Prep & Automation Pipeline

[`scripts/`](../scripts/) hosts specialized Python and Node tools used to build and enrich the catalog:

- **WhatsApp Image OCR:** `ocr_all_whatsapp_rapid.py`, `group_barcodes.py`, and `analyze_cases_ocr.py`.
- **Bulk Excel Processing:** `prepare_excel_catalog.cjs` and `build_full_catalog.cjs` (**2,233 SKUs** indexed inside `src/data/allExcelProducts.json`).
- **Image & Logo Optimization:** `optimize_store_images.mjs` (`sharp`) and `generate_theme_logos.mjs`.
- **Automated QA Harnesses:** `qa_admin_ui.mjs`, `qa_interactions_server.mjs`, `qa_pwa_server.mjs`.

---

<p align="center">
  <a href="../README.md">🏠 Home</a> ·
  <a href="WHATSAPP_AI_SALES_AGENT.md">🤖 AI Sales Agent</a> ·
  <a href="SAHL_AUTOMATION.md">🖥️ Sahl Automation</a> ·
  <a href="ADMIN_DASHBOARD.md">🧭 Admin Dashboard</a> ·
  <a href="CLOUD_WORKFLOWS_AND_WATCHDOG.md">☁️ Cloud Watchdog</a>
</p>
