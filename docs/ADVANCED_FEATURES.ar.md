<div align="center" dir="rtl">
  <a href="./ADVANCED_FEATURES.md">
    <img src="https://img.shields.io/badge/Read_in-English_(Default)-3B82F6?style=for-the-badge" alt="English Version" />
  </a>
  <img src="https://img.shields.io/badge/Language-Arabic_%D8%A7%D9%84%D8%B9%D8%B1%D8%A8%D9%8A%D8%A9-22C55E?style=for-the-badge" alt="Arabic" />
  <br />
  <sub><a href="./ADVANCED_FEATURES.md">English</a> · <strong>العربية</strong></sub>
</div>

---
<p align="center">
  <img src="assets/features-header.svg" alt="JOE Store — 14 Signature Platform Features Beyond a Store" width="100%" />
</p>

<p align="center">
  <a href="../README.ar.md"><img src="https://img.shields.io/badge/%E2%AC%85_Back_to-JOE_Store_README-0F1626?style=for-the-badge&logoColor=FBBF24" alt="Back to README" /></a>
  <img src="https://img.shields.io/badge/Custom_Systems-14_Modules-8B5CF6?style=for-the-badge" alt="14 Modules" />
  <img src="https://img.shields.io/badge/NLP_Search-9_Stages-3B82F6?style=for-the-badge" alt="9 Stages" />
  <img src="https://img.shields.io/badge/Anti--AI_Shield-NOAI_Active-F43F5E?style=for-the-badge" alt="NOAI Shield" />
  <img src="https://img.shields.io/badge/Thermal_Print-Zero--Polling_SSE-D7542B?style=for-the-badge" alt="Zero Polling Print" />
</p>

> **ملف متخصص ضمن وثائق [JOE Store](../README.ar.md)** — يجمع كل **الأنظمة الهندسية والأدوات الفريدة** التي تم بناؤها في المشروع والتي تجعله منصة تشغيل وتجارة ذكية متكاملة تتجاوز بكثير فكرة «موقع بيع تقليدي».

---

## الفهرس السريع

| # | الميزة الفريدة | التقنية الأساسية |
| :-: | :--- | :--- |
| 1 | [محرك البحث الذكي ثنائي اللغة (NLP Search Engine)](#1-محرك-البحث-الذكي-ثنائي-اللغة-bilingual-hybrid-nlp-search) | Pure TS ML · TF-IDF · NB/Rocchio |
| 2 | [محطة الطباعة الحرارية التلقائية بدون Polling](#2-محطة-الطباعة-الحرارية-التلقائية-بدون-polling) | Upstash Redis SSE · Windows Agent |
| 3 | [ماسح الكاميرا للموبايل (QR / Barcode / OCR)](#3-ماسح-الكاميرا-للموبايل-qr--barcode--ocr) | `BarcodeDetector` · `jsQR` · `tesseract.js` |
| 4 | [مولّد باركود GS1-20 الداخلي وملصقات الطباعة](#4-مولّد-باركود-gs1-20-الداخلي-وملصقات-الطباعة) | EAN-13 Prefix `20` · SVG Thermal |
| 5 | [فاحص الاسكرينات الصوتي ودليل الكفرات بالصور](#5-فاحص-الاسكرينات-الصوتي-ودليل-الكفرات-بالصور) | Web Speech `ar-EG` · 113 Covers / 192 Models |
| 6 | [تصدير المنتجات ZIP جاهز لمنصات البيع وأمازون](#6-تصدير-المنتجات-zip-جاهز-لمنصات-البيع-وأمازون) | `fflate` · WebP→JPEG · Manifest |
| 7 | [درع مكافحة الكشط وزواحف الذكاء الاصطناعي](#7-درع-مكافحة-الكشط-وزواحف-الذكاء-الاصطناعي) | Edge Middleware · `X-Joe-Proof` · `noai` |
| 8 | [الدفع الآمن المؤجل والعربون الذكي (Paymob)](#8-الدفع-الآمن-المؤجل-والعربون-الذكي) | Deferred Checkout · HMAC · Idempotency |
| 9 | [نظام نقاط الولاء والمكافآت (Ledger)](#9-نظام-نقاط-الولاء-والمكافآت) | Atomic Ledger · Expiry · Server Caps |
| 10 | [خريطة التوصيل التفاعلية لمحافظات مصر](#10-خريطة-التوصيل-التفاعلية-لمحافظات-مصر) | Leaflet · OpenStreetMap · 27 Governorates |
| 11 | [استوديو الـ 4 ثيمات الرسمية + المعاينة الحية](#11-استوديو-الـ-4-ثيمات-الرسمية--المعاينة-الحية) | CSS Tokens · Dynamic Logos · `?theme=` |
| 12 | [التسويق الذكي والخصوصية القانونية (CAPI & DSAR)](#12-التسويق-الذكي-والخصوصية-القانونية-capi--dsar) | Meta CAPI · Ad Feeds · Consent Gate |
| 13 | [بوابة WhatsApp CRM الآلية + PWA Offline](#13-بوابة-whatsapp-crm-الآلية--pwa-offline) | 8 Auto Triggers · Service Worker + IDB |
| 14 | [خط أنابيب تجهيز الكتالوج والأتمتة المحلية](#14-خط-أنابيب-تجهيز-الكتالوج-والأتمتة-المحلية) | RapidOCR · Excel `2,233` SKUs · `sharp` |

---

## 1. محرك البحث الذكي ثنائي اللغة (Bilingual Hybrid NLP Search)

مبني بالكامل بـ TypeScript داخل [`src/utils/nlpSearch/`](../src/utils/nlpSearch/engine.ts) ويعمل **بدون أي خادم بحث خارجي** (Zero-Server) في المتصفح وNode.js عبر المتجر ولوحة الإدارة والـ API:

| المرحلة | الملف | الوظيفة |
| :-: | :--- | :--- |
| **0** | `keyboardLayout.ts` | تصحيح اتجاه لوحة المفاتيح بالعكس (مثال: لو كتبت `hdt,k` يكتشف تلقائياً إنك تقصد `ايفون` والعكس!) |
| **1** | `intentParser.ts` | استخراج نية المستخدم بـ Regex: سقف سعر، أقل سعر/الأرخص، الأغلى، العروض فقط، المتوفر بالمخزون |
| **2** | `preprocessing.ts` | توحيد الحروف العربية والإنجليزية، حذف كلمات الحشو، Stemming وSubwords |
| **3** | `editDistance.ts` | تصحيح الأخطاء الإملائية بمسافة التحرير (DP Edit Distance) والهيكل الصوتي (Phonetic Skeleton) |
| **4** | `layer1Bilingual.ts` + `bilingualLexicon.ts` | جسر مرادفات ثنائي اللغة AR↔EN واستعادة البادئات من 3 حروف |
| **5** | `cooccurrenceLsa.ts` | توسيع البحث بمصفوفة التواجد المشترك (نافذة ±4 كلمات) وجيب التمام |
| **6** | `classifier.ts` | توقع التصنيف بتعلّم آلي كلاسيكي (Multinomial Naive Bayes + Rocchio Centroids) |
| **7** | `engine.ts` | فهرس مقلوب متناثر `Sublinear Log TF-IDF` (ثنائيات كلمات 1–2 + أحرف 3–5) + مكافأة SKU/موديل/أرقام |
| **8** | `engine.ts` | بوابة رفض النتائج خارج النطاق (OOD Rejection Gate) + بحث نصي دقيق إضافي في وضع الإدارة (`adminMode`) |

> مغطى باختبارات [`tests/nlp-search.test.mjs`](../tests/nlp-search.test.mjs).

---

## 2. محطة الطباعة الحرارية التلقائية بدون Polling

تتيح طباعة بوليصات الشحن والفواتير **تلقائياً فور تأكيد الطلب أو الدفع** في الفرع — **دون إيقاظ قاعدة بيانات Neon باستعلامات متكررة!**

- **الإشعار الفوري ([`server/printPush.js`](../server/printPush.js))**: يستخدم **Upstash Redis REST Pub/Sub** (`joe:print_orders` + SSE `/subscribe`) أو Webhook اختياري (`PRINT_PUSH_WEBHOOK_URL`) لإيقاظ طابعة الفرع لحظياً، مع مفتاح `joe:print_dirty` يُمسح فور تفريغ الطابور.
- **وكيل الطباعة لنظام Windows ([`scripts/branch_print_agent.mjs`](../scripts/branch_print_agent.mjs) · `تشغيل_طابعة_الفواتير.bat`)**:
  - يدعم مقاسات `label_100x150`، `receipt_80`، `receipt_72`، `receipt_58`، `a4`، و`custom`.
  - أوضاع طباعة: **بوليصة + فاتورة مجمّعة (`combined`)** أو **بوليصة فقط (`waybill`)** أو **فاتورة فقط (`invoice`)**.
  - يضم شعار المتجر، رمز **QR ضريبي** (الاسم، الفاتورة، الطلب، السجل التجاري، الرقم الضريبي، الضريبة، الإجمالي)، المتبقي للتحصيل بعد العربون، وملاحظات المندوب.
- **تشغيل متصفح أيضاً**: لوحة التجهيز (`FulfillmentPanel.tsx`) تدعم محطة طباعة حية بنغمة تنبيه صوتية مباشرة من المتصفح.

---

## 3. ماسح الكاميرا للموبايل (QR / Barcode / OCR)

داخل [`src/components/admin/MobileScannerModal.tsx`](../src/components/admin/MobileScannerModal.tsx) — يحوّل هاتف الموظف إلى جهاز جرد احترافي بدون شراء سكنر خارجي:

- **طبقة قراءة ثلاثية**:
  1. واجهة المتصفح الأصلية `BarcodeDetector` (`qr_code`, `ean_13`, `ean_8`, `upc_a`, `upc_e`, `code_128`, `code_39`, `itf`).
  2. بديل JavaScript خالص عبر `jsQR` (مع محاولة عكس الألوان للأكواد الصعبة).
  3. **تحليل صور OCR عبر `tesseract.js`** لاستخراج الأرقام من الملصقات الباهتة أو المقصوصة مع تحويل الأرقام الهندية (`٠-٩`) إلى غربية.
- دعم **تشغيل الفلاش (Torch)**، **رفع صورة جاهزة**، و**اهتزاز التأكيد (`navigator.vibrate`)**.

---

## 4. مولّد باركود GS1-20 الداخلي وملصقات الطباعة

داخل [`src/utils/barcodeGenerator.ts`](../src/utils/barcodeGenerator.ts):

- يولّد باركود **EAN-13 داخلي صالح تماماً ببادئة GS1 المحجوزة `20`** — فلا يتصادم أبداً مع باركود المصانع العالمية (`694...`, `622...`, `880...`).
- حساب وتحقق من **خانة التدقيق (Check Digit)** وتشفير `L/G/R Parity` لرسم **SVG دقيق**.
- تصدير صفحات طباعة جاهزة بمقاس **حراري `50×25mm`** أو **شبكة `A4`**.

---

## 5. فاحص الاسكرينات الصوتي ودليل الكفرات بالصور

- **فاحص الاسكرينات ([`ScreenFinder.tsx`](../src/pages/admin/ScreenFinder.tsx))**: **56 باكتة / 192 موديل هاتف** مع **بحث صوتي باللهجة المصرية (`SpeechRecognition: ar-EG`)**، التبديل بين وضع الموديل ووضع الباكتة، حفظ أماكن الرفوف والمفضلة، إضافات يدوية محفوظة في DB، وتصدير CSV.
- **دليل الكفرات ([`CoverFinder.tsx`](../src/pages/admin/CoverFinder.tsx))**: **113 صورة مفهرسة** (مصغرات WebP 640px + عرض كامل 1920px)، فلاتر الماركة/التصميم/حاجة المراجعة، تعديلات مشتركة بين الموظفين (`cover_catalog_overrides`)، إضافات يدوية، وتصدير CSV.
- تفاصيل إضافية في [`docs/COVERS_AND_ACCESS.ar.md`](COVERS_AND_ACCESS.ar.md) و[`docs/STORE_EXPANSION.ar.md`](STORE_EXPANSION.ar.md).

---

## 6. تصدير المنتجات ZIP جاهز لمنصات البيع وأمازون

داخل [`src/utils/productExportZip.ts`](../src/utils/productExportZip.ts):

- بضغطة واحدة من جدول المنتجات يُجمّع المنتج في ملف **ZIP مضغوط (`fflate`)** يحتوي:
  - كل صور المعرض والبانرات (بأسماء آمنة لنظام Windows وبدون تصادم مع الأسماء المحجوزة مثل `CON/PRN/AUX`).
  - خيار **تحويل صور WebP إلى JPEG** لتوافق منصات البيع الخارجية.
  - ملف `details.txt` منسق باللغة العربية والإنجليزية يتضمن **تلميحات مطابقة حالة أمازون** (`New`, `Used - Like New`, `Used - Good`) و`manifest.json` بكل بيانات الصور.

---

## 7. درع مكافحة الكشط وزواحف الذكاء الاصطناعي

داخل [`middleware.js`](../middleware.js) و[`lib/botShield.js`](../lib/botShield.js):

- حقن ترويسات منع تدريب الذكاء الاصطناعي: `X-Robots-Tag: noai, noimageai` و`TDM-Reservation: 1`.
- حظر زواحف AI المعروفة (`GPTBot`, `ClaudeBot`, `Google-Extended`, `PerplexityBot`, `CCBot`, `Bytespider`, إلخ) وأدوات الكشط (`curl`, `python-requests`, `Playwright`, `Selenium`, `Scrapy`, إلخ).
- **السماح الانتقائي** لمحركات البحث والسوشيال الشرعية (`Googlebot`, `Bingbot`, `WhatsApp`, `FacebookExternalHit`, `FacebookCatalog`) لبقاء الـ SEO ومعاينات الروابط والكتالوج الإعلاني شغالة بكفاءة.
- **بصمة متصفح موقّعة (`X-Joe-Proof`)**: توقيع `FNV-1a` + Nonce يمنع برامج Python/curl من الوصول إلى `/api/store` حتى لو زيّفت الـ `User-Agent`، مع حماية `/meta-feed.csv|xml` لغير زواحف الكتالوج أو الجلسات المصرح لها.

---

## 8. الدفع الآمن المؤجل والعربون الذكي

داخل [`server/paymentGateway.ts`](../server/paymentGateway.ts) و[`server/pricing.ts`](../server/pricing.ts) و[`server/orderWrites.ts`](../server/orderWrites.ts):

- **تسعير موثوق من السيرفر فقط**: كل أسعار المنتجات والخصومات ورسوم الشحن تُحسب على السيرفر من صفوف قاعدة البيانات الحقيقية.
- **الإنشاء المؤجل بعد تأكيد Paymob (`pending_checkouts`)**: لا يُنشأ الطلب ولا يُخصم المخزون ولا تُرسل الإشعارات إلا بعد وصول Callback موقّع بـ **HMAC-SHA256** والتحقق من تطابق المبلغ المدفوع.
- **مفتاح `idempotency_key`**: يمنع الخصم المزدوج أو تكرار الطلبات.
- **لوحة محاولات الدفع (`PaymentAttemptsPanel.tsx`)**: تكشف كل محاولات Paymob وأسباب الفشل والتوقيت.
- **العربون الذكي حسب المحافظة (`DepositSettingsCard.tsx`)**: ثابت أو نسبة مئوية مع حد أدنى، بالإضافة إلى وضع الطلب عبر واتساب عند نفاد المخزون وزر اختبار `allow_cod`.

---

## 9. نظام نقاط الولاء والمكافآت

داخل [`lib/points.js`](../lib/points.js) و[`src/pages/PointsPage.tsx`](../src/pages/PointsPage.tsx):

- جدول سجل نقاط مستقل (`loyalty_points_ledger`) يدعم **انتهاء الصلاحية** (`remaining_points` + `expires_at`).
- فهرس فريد (`idx_loyalty_unique_claim`) لمنع استلام البونص مرتين.
- **مصادر النقاط**: بونص الترحيب + كود خصم اختياري، نقاط على كل 100 ج.م. (عند الطلب أو عند التسليم)، بونص التقييم (عند الموافقة).
- **الاستبدال الآمن على السيرفر**: `calculateServerPointsRedemption` يتحقق من الحد الأدنى للنقاط، قيمة النقطة، وأقصى نسبة خصم مسموحة من قيمة الطلب.

---

## 10. خريطة التوصيل التفاعلية لمحافظات مصر

داخل [`src/components/LocationPickerMap.tsx`](../src/components/LocationPickerMap.tsx) و[`src/utils/egyptLocation.ts`](../src/utils/egyptLocation.ts) و[`src/components/DetailedAddressFields.tsx`](../src/components/DetailedAddressFields.tsx):

- خريطة **Leaflet + OpenStreetMap** بدبوس قابل للسحب وزر تحديد الموقع GPS تغطي **الـ 27 محافظة مصرية**.
- تغليف منظم للعنوان (`__joeDelivery: 1`) يحفظ الشارع، المبنى، الدور، الشقة، العلامة المميزة، الرمز البريدي، رابط الخريطة، وتعليمات المندوب مع توافق كامل مع الملاحظات القديمة.

---

## 11. استوديو الـ 4 ثيمات الرسمية + المعاينة الحية

داخل [`src/utils/storeThemes.ts`](../src/utils/storeThemes.ts) و[`src/themes.css`](../src/themes.css) (انظر المعاينة البصرية في [الصفحة الرئيسية](../README.ar.md)):

- **4 هويات كاملة** (`royal_gold`، `monochrome_noir`، `vanilla_espresso`، `vanilla_espresso_gold`)، كل ثيم له **وضع فاتح ووضع داكن** وشعارات مخصصة (`public/logos/`) وأنماط أزرار وملمس جلد ماكرو / لمعة Spot-UV / حواف ذهب 24K.
- **معاينة لحظية عبر رابط URL**: أضف `?theme=monochrome_noir` (أو أي معرّف ثيم) لتجربته في جلستك فقط، و`?theme=reset` للعودة للثيم الرسمي.

---

## 12. التسويق الذكي والخصوصية القانونية (CAPI & DSAR)

- **Meta Conversions API من السيرفر ([`server/metaCapi.ts`](../server/metaCapi.ts))**: يرسل أحداث `Purchase` / `InitiateCheckout` / `ViewContent` مع تشفير **SHA-256** للهاتف والبريد والمدينة ومعرّفات `fbp/fbc`.
- **تغذية الإعلانات الديناميكية ([`server/feeds.js`](../server/feeds.js))**: `/meta-feed.csv`، `/meta-feed.xml` (Google Shopping / Meta Catalog مع `mpn` و`gtin` وحالة `new`/`used`)، و`/sitemap.xml` مع الصور.
- **مولّد روابط إعلانات UTM + روابط منشورات السوشيال للمنتج** (`src/utils/adLinks.ts`).
- **الخصوصية والامتثال القانوني**:
  - **بوابة موافقة الكوكيز الصارمة (`CookieBanner.tsx`)**: لا يعمل Meta Pixel أو GA4 أو Web Vitals أو تتبع الزوار قبل الموافقة الصريحة.
  - **فصل الموافقات الاختيارية**: الشروط والأحكام منفصلة عن موافقة عروض واتساب وتخصيص الذكاء الاصطناعي وتأكيد السن.
  - **حقوق DSAR**: تصدير بيانات العميل JSON (`exportMyData`)، إلغاء الموافقة بضغطة واحدة، حذف مع إخفاء كامل للهوية (`deleteUser`)، وقناة بلاغ خرق البيانات خلال 48 ساعة (`data_breach_reports`).

---

## 13. بوابة WhatsApp CRM الآلية + PWA Offline

- **WhatsApp CRM ([`server/whatsappCrm.ts`](../server/whatsappCrm.ts))**: 8 مُحفِّزات إرسال مستقلة، قوالب رسائل جاهزة بالمتغيرات، رابط تأكيد فوري للموظف (`customer_wa_link`)، وتصريف آمن عبر طابور `background_jobs`.
- **PWA قابل للتثبيت والعمل دون إنترنت**: يُبنى تلقائياً عبر `scripts/build_pwa.mjs` مع Service Worker (`dist/sw.js`) يخزن القالب الأساسي و100 صورة (بحد 2MB للصورة) + نسخة كتالوج عامة في **IndexedDB** تخفي الحقول السرية وتعطل الشراء والإدارة أثناء انقطاع الشبكة (التفاصيل في [`docs/INSTALL_AND_OFFLINE.ar.md`](INSTALL_AND_OFFLINE.ar.md)).

---

## 14. خط أنابيب تجهيز الكتالوج والأتمتة المحلية

تضم مجلدات [`scripts/`](../scripts/) مجموعة أدوات Python وNode متخصصة استخدمت في بناء وإثراء الكتالوج:

- **معالجة صور واتساب بـ OCR**: `ocr_all_whatsapp_rapid.py` و`group_barcodes.py` و`analyze_cases_ocr.py`.
- **استيراد ملفات Excel الضخمة**: `prepare_excel_catalog.cjs` و`build_full_catalog.cjs` (تغطي **2,233 صنفاً** مفهرساً داخل `src/data/allExcelProducts.json`).
- **ضغط الصور وتحسينها**: `optimize_store_images.mjs` (باستخدام `sharp`) و`generate_theme_logos.mjs` لتوليد شعارات الثيمات الـ 4.
- **حزم QA آلية**: `qa_admin_ui.mjs`, `qa_interactions_server.mjs`, `qa_pwa_server.mjs`.

---

<p align="center">
  <a href="../README.ar.md">🏠 الرئيسية</a> ·
  <a href="SAHL_AUTOMATION.ar.md">🖥️ أتمتة سهل</a> ·
  <a href="ADMIN_DASHBOARD.ar.md">🧭 لوحة الإدارة</a> ·
  <a href="CLOUD_WORKFLOWS_AND_WATCHDOG.ar.md">🤖 أتمتة السحابة والمراقب</a>
</p>
