<div align="center" dir="rtl">
  <a href="./INSTALL_AND_OFFLINE.md">
    <img src="https://img.shields.io/badge/Read_in-English_(Default)-3B82F6?style=for-the-badge" alt="English Version" />
  </a>
  <img src="https://img.shields.io/badge/Language-Arabic_%D8%A7%D9%84%D8%B9%D8%B1%D8%A8%D9%8A%D8%A9-22C55E?style=for-the-badge" alt="Arabic" />
  <br />
  <sub><a href="./INSTALL_AND_OFFLINE.md">English</a> · <strong>العربية</strong></sub>
</div>

---

# التثبيت والتصفح دون إنترنت (PWA)

متجر **JOE Store** هو تطبيق ويب تقدمي قابل للتثبيت (PWA) على نطاق Vercel مباشرةً مع أيقونات 192/512 PNG وأيقونة Maskable وعرض `standalone` واختصارات للكتالوج والمفضلة بدون الحاجة لمتجر تطبيقات.

يعرض الموقع دعوة تثبيت قابلة للإغلاق فور إتاحة المتصفح لحدث `beforeinstallprompt` (مع تأجيل 7 أيام عند الإغلاق)، ويوفر زر تثبيت دائم في الفوتر بإرشادات يدوية (Safari على iPhone/iPad).

يولّد بناء الإنتاج `dist/sw.js` من `pwa/service-worker.template.js` لتخزين القالب الأساسي والـ chunks والأيقونات وصفحة عدم الاتصال. **لا يتم اعتراض أو تخزين مسارات `/api/` أو طلبات `POST` أو النطاقات الخارجية أبداً.** تُخزَّن صور المنتجات المحلية فقط بحد أقصى 100 صورة و2 MB لكل صورة.

تُحفَظ نسخة عامة فقط من الكتالوج داخل **IndexedDB** بدون المنتجات المخفية أو أسعار التكلفة أو الجلسات أو بيانات العملاء. عند انقطاع الإنترنت تُعرض النسخة المحفوظة مع وقت آخر تحديث وتتعطل عمليات الشراء والإدارة والتقارير الجاهزة لحين عودة الاتصال وتحديث الأسعار الحية.
