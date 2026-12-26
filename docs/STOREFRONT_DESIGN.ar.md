<div align="center" dir="rtl">
  <a href="./STOREFRONT_DESIGN.md">
    <img src="https://img.shields.io/badge/Read_in-English_(Default)-3B82F6?style=for-the-badge" alt="English Version" />
  </a>
  <img src="https://img.shields.io/badge/Language-Arabic_%D8%A7%D9%84%D8%B9%D8%B1%D8%A8%D9%8A%D8%A9-22C55E?style=for-the-badge" alt="Arabic" />
  <br />
  <sub><a href="./STOREFRONT_DESIGN.md">English</a> · <strong>العربية</strong></sub>
</div>

---

# تحديث تصميم واجهة المتجر

تحافظ واجهة المتجر على خلفية ورقية دافئة وفاتحة وخطوط زيتونية داكنة وأزرار بلون الطمي (`Terracotta`) مع ألوان هادئة للأقسام. تبقى جميع الصور والأسعار والتوافر والتقييمات والضمان قادمة من الكتالوج الفعلي.

## مصادر الحركة والمكونات
- **GSAP + SplitText + React (`@gsap/react`):** تُحمَّل وحدة الحركة بشكل منفصل؛ تظهر العناوين سطراً بسطر بعد استقرار الخطوط بدون تقطيع الحروف العربية، وتعمل حركات التمرير مرة واحدة فقط مع احترام `prefers-reduced-motion`.
- **React Bits `SpotlightCard`:** مُكيَّفة للبطاقات الفاتحة وتتتبع المؤشر محلياً بدون حلقات رسوم متواصلة وتتوقف على اللمس أو `reduced-motion` (الترخيص محفوظ في `third-party/REACT_BITS_LICENSE.md`).
- **21st.dev:** مرجع معمارية المكونات القابلة لإعادة الاستخدام.

يبقى كامل المحتوى مقروءاً وقابلاً للتشغيل قبل تحميل وحدة الحركة، وقد تم التحقق عبر بناء الإنتاج و96 اختباراً ومعاينة محلية للقراءة فقط على سطح المكتب والجوال بالعربية والإنجليزية.
