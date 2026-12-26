<div align="center" dir="rtl">
  <a href="./IMPLEMENTATION_PLAN.md">
    <img src="https://img.shields.io/badge/Read_in-English_(Default)-3B82F6?style=for-the-badge" alt="English Version" />
  </a>
  <img src="https://img.shields.io/badge/Language-Arabic_%D8%A7%D9%84%D8%B9%D8%B1%D8%A8%D9%8A%D8%A9-22C55E?style=for-the-badge" alt="Arabic" />
  <br />
  <sub><a href="./IMPLEMENTATION_PLAN.md">English</a> · <strong>العربية</strong></sub>
</div>

---
# خطة التنفيذ وتجهيز الإنتاج (Implementation Plan)
**المشروع:** متجر جو ستور (JOE Store)  
**الحالة:** معتمدة ومُنفذة لمرحلة الإطلاق  

---

## المرحلة 1: تحصين الأمان وترويسات الشبكة (Security & Headers Hardening)
*الأولوية: قصوى (P0) — الحالة: مكتملة*

- **المهام:**
  - إضافة ترويسات الحماية المتقدمة على Vercel CDN في `vercel.json` (`HSTS`, `X-Content-Type-Options`, `X-Frame-Options`, `Referrer-Policy`, `Permissions-Policy`).
  - عزل نقطة مراقبة الخادم `/api/health` وحجب معلومات الاتصال الداخلي وقاعدة البيانات واختبارات SMTP عن الفحص العام غير المصرح.
  - تنظيف ترويسات الـ CORS في نقاط المصادقة وتأكيد حماية الـ Same-Origin.
- **معايير القبول (Acceptance Criteria):**
  - الاستجابة لطلبات المتجر تتضمن الترويسات الأمنية دون التأثير على ملفات PWA أو أيقونات المتجر.
  - لا يتم كشف أسماء قواعد البيانات أو أطوال كلمات المرور عند استدعاء `/api/health`.
- **ملاحظات التراجع (Rollback):**
  - استعادة النسخة السابقة من `vercel.json` و `api/health.js` من Git.

---

## المرحلة 2: محركات البحث والأرشفة الفنية (Technical SEO & Structured Data)
*الأولوية: عالية (P1) — الحالة: مكتملة*

- **المهام:**
  - إنشاء `public/robots.txt` لتنظيم الزحف وحظر مسارات الإدارة وواجهات البرمجة الخلفية.
  - إنشاء `public/sitemap.xml` متوافق مع معايير Sitemaps.org لجميع الصفحات العامة.
  - تحديث `vercel.json` لضمان تقديم ملفات `robots.txt` و `sitemap.xml` مباشرة دون إعادة توجيه للـ SPA.
  - إضافة وسوم Open Graph و Twitter Cards وبيانات المتجر الجغرافية والتجارية بصيغة Schema.org JSON-LD داخل `index.html`.
- **معايير القبول:**
  - طلب `https://joestore.com.eg/robots.txt` يعيد نص الملف الفعلي بحالة 200.
  - طلب `https://joestore.com.eg/sitemap.xml` يعيد ملف XML صالحاً.
  - معاينة الرابط على واتساب وفيسبوك تعرض الشعار والوصف الصحيح للمتجر بالمنصورة.

---

## المرحلة 3: التحقق والتجميع وضبط الجودة (Testing & Build Verification)
*الأولوية: عالية (P1) — الحالة: مكتملة*

- **المهام:**
  - تشغيل جناح الاختبارات الشامل بالكامل (`node --test tests/*.test.mjs`).
  - تشغيل أمر التجميع للإنتاج (`npm run build`).
  - التأكد من تجديد بصمة الـ Service Worker PWA وتضمين الملفات الأساسية.
- **معايير القبول:**
  - اجتياز 102 اختبار بنسبة نجاح 100%.
  - نجاح بناء حزم جافاسكربت وCSS بدون أخطاء TypeScript.

---

## المرحلة 4: استبدال الكتالوج وإدخال المنتجات الحقيقية (Catalog Transition)
*الأولوية: مرحلة الإطلاق المباشر (Next Action)*

- **المهام:**
  - إتاحة سكريبت أمان للنسخ الاحتياطي وحذف الكتالوج التجريبي (`scripts/manage_catalog.mjs`).
  - توفير مسار استلام الصور (`catalog_intake/incoming`).
  - بناء آلية المعالجة بالذكاء الاصطناعي والبحث عن المواصفات والصور الرسمية (`scripts/ingest_real_product.mjs`).
  - توثيق الإجراءات خطوة بخطوة في `CATALOG_REAL_PRODUCTS_GUIDE.ar.md`.
- **معايير القبول:**
  - إمكانية أخذ نسخة احتياطية من المنتجات الحالية بضغطة زر.
  - تصفير المنتجات الوهمية دون المساس بالمستخدمين، الطلبات، أو إعدادات المتجر.
  - إدخال المنتجات الحقيقية بصور عالية الدقة وتفاصيل دقيقة من خلال صور المحل.
