<div align="center" dir="rtl">
  <a href="./ADMIN_DASHBOARD.md">
    <img src="https://img.shields.io/badge/Read_in-English_(Default)-3B82F6?style=for-the-badge" alt="English Version" />
  </a>
  <img src="https://img.shields.io/badge/Language-Arabic_%D8%A7%D9%84%D8%B9%D8%B1%D8%A8%D9%8A%D8%A9-22C55E?style=for-the-badge" alt="Arabic" />
  <br />
  <sub><a href="./ADMIN_DASHBOARD.md">English</a> · <strong>العربية</strong></sub>
</div>

---
<p align="center">
  <img src="assets/admin-header.svg" alt="JOE Store — Admin Dashboard & 25-Section RBAC Hub" width="100%" />
</p>

<p align="center">
  <a href="../README.ar.md"><img src="https://img.shields.io/badge/%E2%AC%85_Back_to-JOE_Store_README-0F1626?style=for-the-badge&logoColor=FBBF24" alt="Back to README" /></a>
  <img src="https://img.shields.io/badge/RBAC_Sections-26_Modules-F59E0B?style=for-the-badge&logoColor=080C14" alt="26 Sections" />
  <img src="https://img.shields.io/badge/Sidebar_Groups-5_Categories-3B82F6?style=for-the-badge" alt="5 Groups" />
  <img src="https://img.shields.io/badge/Auth-scrypt_%2B_TOTP_2FA-10B981?style=for-the-badge" alt="scrypt + TOTP" />
  <img src="https://img.shields.io/badge/Shift_UI-Eye--Comfort_Dark-8B5CF6?style=for-the-badge" alt="Eye Comfort Dark" />
</p>

> **ملف متخصص ضمن وثائق [JOE Store](../README.ar.md)** — يغطي لوحة إدارة المتجر كاملةً (`AdminShell` + الـ **25 قسماً** المحمية بـ RBAC + كل بطاقات الإعدادات والتخصيص).

---

## المعمارية والصلاحيات (`lib/access.js`)

لوحة الإدارة ليست صفحة واحدة ثابتة، بل مساحة عمل ERP/CRM كاملة ثنائية اللغة (AR/EN) تتحكم فيها قائمة Allowlist صارمة في [`lib/access.js`](../lib/access.js):

- **3 مستويات وصول**: عميل (`customer`) · موظف بصلاحيات أقسام محددة (`admin_permissions` JSONB) · مدير كامل (`admin`).
- **حماية المالك والمُنفِّذ**: لا يمكن خفض صلاحية حساب المالك أو الحساب الحالي من محرر الصلاحيات.
- **تحقق مزدوج (Client + Server)**: نفس السياسة تقود ظهور التبويبات في `AdminShell.tsx` وتفحص كل طلب إداري على السيرفر في `api/store.ts` من قاعدة البيانات مباشرةً.
- **تحديث تلقائي للصلاحيات**: عند عودة التركيز للتبويب أو استعادة الإنترنت أو كل 60 ثانية.
- **وضع العين المريحة للورديات الطويلة (`Eye-Comfort Mode`)**: زر قمر/شمس خاص بالإدارة فقط (`joe_admin_dark_v1`) يعكس الألوان بنعومة مع إعادة عكس الصور والأيقونات دون المساس بمظهر المتجر للعملاء.
- **بحث ذكي داخل الشريط الجانبي**: يعتمد على محرك `smartTextMatches` من `src/utils/nlpSearch`.

---

## خريطة الـ 26 قسماً داخل المجموعات الـ 5

### 1. الإدارة (Management — 2)

| القسم | المسار `?section=` | المكونات / الوظائف |
| :--- | :--- | :--- |
| **نظرة عامة** | `overview` | [`OverviewPanel.tsx`](../src/pages/admin/OverviewPanel.tsx) — بطاقات KPI حية ونوافذ تفاصيل Drill-down فورية |
| **تحليلات المبيعات** | `analytics` | [`AdminTools.tsx`](../src/pages/admin/AdminTools.tsx) — تقارير المبيعات المسلّمة مع فلتر زمني من/إلى وبطاقات تفصيلية |

### 2. الكتالوج والمخزون (Catalog & Stock — 7)

| القسم | المسار `?section=` | المكونات / الوظائف |
| :--- | :--- | :--- |
| **المنتجات** | `products` | [`ProductsCatalogManager.tsx`](../src/pages/admin/ProductsCatalogManager.tsx) — عرض جدول/شبكة، تعديل وحفظ سريع Inline، تعديل جماعي Bulk Update (سعر/سعر أصلي/مخزون)، إخفاء/إظهار/تمييز/نسخ/حذف، رفع صور متحقق منه، وتصدير **ملف ZIP جاهز لمنصات البيع مثل أمازون** (`productExportZip.ts`) |
| **كتالوج الويب سكرابينج** | `scraped_catalog` | [`ScrapedCatalogPanel.tsx`](../src/pages/admin/ScrapedCatalogPanel.tsx) — منصة مراجعة واعتماد **14,336 منتجاً** مسحوباً من 19 موقع مورد/ماركة (`scraped_products`) بدون تلويث جدول المتجر الحي، مع مطابقة ذكية مع المنتجات الموجودة، مزامنة صور/مواصفات، واعتماد مباشر بالأسعار والمخزون |
| **المخزون والتقارير** | `inventory` | [`InventoryTab.tsx`](../src/pages/admin/InventoryTab.tsx) & [`InventoryReportsPanel.tsx`](../src/pages/admin/InventoryReportsPanel.tsx) — تقارير التقييم والتكلفة وتصدير CSV/XLSX مع حماية ضد Formula Injection |
| **مراجعة البيانات والصور** | `quality` | [`AdminTools.tsx`](../src/pages/admin/AdminTools.tsx) — اكتشاف المنتجات الناقصة (صورة، سعر، تكلفة، موديل، ماركة، صورة توضيحية، تفاصيل غير موثقة) |
| **الجرد ومطابقة الكميات** | `stocktake` | [`AdminTools.tsx`](../src/pages/admin/AdminTools.tsx) — مسودة جرد محفوظة محلياً، **ماسح كاميرا QR/باركود/OCR للموبايل** (`MobileScannerModal.tsx`)، توليد باركود GS1-20، تصدير CSV، وإرسال أمر **«جرد مخزن» مباشرة إلى سهل** |
| **خطة إعادة الطلب** | `reorder` | [`AdminTools.tsx`](../src/pages/admin/AdminTools.tsx) — اقتراح الكميات المطلوبة بناءً على حد الطلب (`threshold`) والمستهدف (`target`) |
| **عروض الموردين** | `suppliers` | [`SupplierQuotesPanel.tsx`](../src/pages/admin/SupplierQuotesPanel.tsx) — حفظ ومقارنة أسعار الموردين |

### 3. العملاء والتواصل (Customers & Comms — 8)

| القسم | المسار `?section=` | المكونات / الوظائف |
| :--- | :--- | :--- |
| **الطلبات والمبيعات** | `orders` | إدارة الطلبات مع الترقيم من السيرفر + لوحة [`PaymentAttemptsPanel.tsx`](../src/pages/admin/PaymentAttemptsPanel.tsx) لعرض محاولات Paymob وأسباب الفشل والتوقيت + مراجعة التقييمات [`ReviewsModerationPanel.tsx`](../src/pages/admin/ReviewsModerationPanel.tsx) |
| **التجهيز والشحن** | `fulfillment` | [`FulfillmentPanel.tsx`](../src/pages/admin/FulfillmentPanel.tsx) — قوائم التحضير (Picking)، مسح الأصناف للتغليف (Packing)، لوحة التوصيل، سجل المرتجعات/الرفض، ومحطة طباعة تلقائية مباشرة مع نغمة صوتية (`playPrintChime`) |
| **الدعم الفني** | `support` | [`SupportPanel.tsx`](../src/pages/admin/SupportPanel.tsx) — تذاكر دعم العملاء المرتبطة بـ Possession Cookie |
| **العملاء والسلات** | `crm` | [`CustomerCrmTab.tsx`](../src/pages/admin/CustomerCrmTab.tsx) — ملفات العملاء، السلات المتروكة، والتواصل المباشر |
| **زوار بدون حساب** | `guests` | [`GuestVisitorsTab.tsx`](../src/pages/admin/GuestVisitorsTab.tsx) & [`GuestInsightsModal.tsx`](../src/pages/admin/GuestInsightsModal.tsx) — تتبع الزوار (مرتبط بموافقة الكوكيز) مع فلاتر القناة والجهاز والشريحة والصفحات المشاهدة والسلة والطلبات، وتصدير CSV |
| **المستخدمون والصلاحيات** | `users` | [`UsersTab.tsx`](../src/pages/admin/UsersTab.tsx) — إدارة الأدوار ومربعات الصلاحيات للـ 26 قسماً |
| **رسائل البريد** | `emails` | [`EmailTemplatesTab.tsx`](../src/pages/admin/EmailTemplatesTab.tsx) — قوالب البريد الإلكتروني عبر Gmail SMTP / Brevo / Resend |
| **إعدادات واتساب** | `whatsapp` | [`WhatsAppCrmAdminSection.tsx`](../src/pages/admin/WhatsAppCrmAdminSection.tsx) — تفعيل/تعطيل **8 مُحفِّزات إرسال تلقائي** وتخصيص كل قوالب الرسائل بالمتغيرات |

### 4. أدوات المحل (Store Tools — 5)

| القسم | المسار `?section=` | المكونات / الوظائف |
| :--- | :--- | :--- |
| **فاحص الاسكرينات** | `screens` | [`ScreenFinder.tsx`](../src/pages/admin/ScreenFinder.tsx) — **56 باكتة / 192 موديل** مع بحث صوتي مصري (`ar-EG`)، مفضلة، مواقع رفوف، إضافات يدوية محفوظة في DB، وتصدير CSV |
| **دليل الكفرات** | `covers` | [`CoverFinder.tsx`](../src/pages/admin/CoverFinder.tsx) — **113 صورة مفهرسة**، فلاتر ماركة/تصميم/مراجعة/مفضلة، تعديلات مشتركة في `cover_catalog_overrides`، إضافات يدوية، وتصدير CSV |
| **حاسبة التسعير والربح** | `pricing` | [`AdminTools.tsx`](../src/pages/admin/AdminTools.tsx) — حساب سعر البيع المقترح انطلاقاً من التكلفة والرسوم والعمولة وهامش الربح |
| **بطاقات الأسعار والطباعة** | `labels` | [`AdminTools.tsx`](../src/pages/admin/AdminTools.tsx) — توليد وطباعة 3 أنماط: بطاقات أسعار A4، ملصقات باركود EAN-13 شبكة A4، وملصقات حرارية `50×25mm` |
| **مركز الأدوات** | `tools` | [`AdminTools.tsx`](../src/pages/admin/AdminTools.tsx) — دليل سريع يجمع كل أدوات المحل المصرح للمستخدم بفتحها |

### 5. الإعدادات والأنظمة المتقدمة (Settings — 4)

| القسم | المسار `?section=` | المكونات / الوظائف |
| :--- | :--- | :--- |
| **نظام النقاط والمكافآت** | `points` | [`PointsPanel.tsx`](../src/pages/admin/PointsPanel.tsx) — ضبط بونص الترحيب، النقاط لكل 100 ج.م.، بونص التقييم، مدة الصلاحية، قيمة النقطة، والحد الأقصى للاستبدال |
| **ربط سهل الحقيقي (RPA)** | `sahl` | [`SahlSyncStudio.tsx`](../src/pages/admin/SahlSyncStudio.tsx) — استوديو أتمتة سهل الكامل ← راجع الدليل المخصص: **[أتمتة سهل](SAHL_AUTOMATION.ar.md)** |
| **الأمان وسجل المراجعة** | `security` | [`SecurityPanel.tsx`](../src/pages/admin/SecurityPanel.tsx) — إعداد/تفعيل/تعطيل **TOTP 2FA**، تسجيل الخروج من كل الأجهزة، **سجل المراجعة (`Audit Log`)**، **التنبيهات الحية (`system_alerts`)**، وقناة **بلاغات خرق البيانات (`data_breach_reports` — 48 ساعة)** |
| **المظهر وإعدادات المتجر** | `settings` | يضم كل بطاقات الإعدادات التفصيلية الموضحة بالأسفل ⬇️ |

---

## بطاقات الإعدادات والتخصيص داخل لوحة الإدارة

| البطاقة | الملف | أهم الإعدادات |
| :--- | :--- | :--- |
| **استوديو المظهر والثيمات** | [`ThemeStudioCard.tsx`](../src/pages/admin/ThemeStudioCard.tsx) | التبديل بين **4 ثيمات رسمية** (`royal_gold`, `monochrome_noir`, `vanilla_espresso`, `vanilla_espresso_gold`) + معاينة حية عبر `?theme=<id>` + Light/Dark |
| **إعدادات الطابعة والفواتير** | [`PrintSettingsCard.tsx`](../src/pages/admin/PrintSettingsCard.tsx) | مقاسات `100×150` / `80mm` / `72mm` / `58mm` / `A4` / `custom`، وضع القالب (`combined` / `waybill` / `invoice`)، عدد النسخ، QR الضريبي، إظهار الشعار والأسعار والـ SKU، وتوليد توكن محطة الطباعة |
| **إعدادات العربون والدفع عند الاستلام** | [`DepositSettingsCard.tsx`](../src/pages/admin/DepositSettingsCard.tsx) | نمط العربون (`fixed` / `percentage`)، الحد الأدنى، معاينة فورية لـ المنصورة/القاهرة، وزر اختبار `allow_cod` لإجراء طلبات تجريبية بدون دفع |
| **بوابة الدفع الإلكتروني** | [`PaymentGatewaySettingsCard.tsx`](../src/pages/admin/PaymentGatewaySettingsCard.tsx) | اختيار المزوّد (`paymob` / `kashier`)، الوضع (`test` / `live`)، معرّفات التكامل للبطاقة والمحفظة، التحقق من توافق مفاتيح الاختبار/الإنتاج ووجود HMAC |
| **أدوات التسويق والإعلانات** | [`MarketingAdToolsCard.tsx`](../src/pages/admin/MarketingAdToolsCard.tsx) | رقم **Meta Pixel ID** وتفعيل الأحداث، **Google Analytics 4**، تحقق **Google Search Console**، وروابط الكتالوج الفوري `/meta-feed.csv` · `/meta-feed.xml` · `/sitemap.xml` |
| **إعدادات واتساب الآلي** | [`WhatsAppCrmAdminSection.tsx`](../src/pages/admin/WhatsAppCrmAdminSection.tsx) | الـ 8 مُحفِّزات المستقلة: `admin_new_order` · `order_confirmed` · `payment_verified` · `processing` · `shipped` · `out_for_delivery` · `delivered` · `cancelled` + قوالب نصية مخصصة |
| **إدارة الأقسام** | [`CategoryManagerCard.tsx`](../src/pages/admin/CategoryManagerCard.tsx) | إنشاء/تعديل/ترتيب أقسام المتجر |
| **خدمة العملاء** | [`CustomerServiceSettingsCard.tsx`](../src/pages/admin/CustomerServiceSettingsCard.tsx) | بيانات التواصل، أوقات العمل، وسياسة وضع الطلبات عبر واتساب عند نفاد المخزون |
| **محرر الصفحات القانونية** | [`PolicyPagesEditorCard.tsx`](../src/pages/admin/PolicyPagesEditorCard.tsx) | تحرير الشروط والخصوصية والاستبدال والاسترجاع والشحن |

---

## ميزات إضافية للعمل اليومي

- **إشعارات وتقارير فورية بدون كاش**: قراءة لوحة الإدارة والمنتجات والطلبات تتم عبر `POST /api/store` مع `Cache-Control: no-store` لضمان رؤية الأسعار السرية (`cost_price`) والمنتجات المخفية وأحدث التعديلات فوراً.
- **نوافذ تفاصيل موحدة (Drill-down Dialogs)**: الضغط على أي رقم أو اسم منتج أو طلب يفتح تفاصيله الكاملة عبر `DetailsDialog` مع روابط تنفيذية مباشرة.
- **استيراد Excel الجماعي**: [`ExcelImportModal.tsx`](../src/components/ExcelImportModal.tsx) باستخدام `read-excel-file` مع تحديثات SQL مجمّعة (`jsonb_to_recordset`).

---

<p align="center">
  <a href="../README.ar.md">🏠 الرئيسية</a> ·
  <a href="SAHL_AUTOMATION.ar.md">🖥️ أتمتة سهل</a> ·
  <a href="CLOUD_WORKFLOWS_AND_WATCHDOG.ar.md">🤖 أتمتة السحابة والمراقب</a> ·
  <a href="ADVANCED_FEATURES.ar.md">✨ المميزات الفريدة</a>
</p>
