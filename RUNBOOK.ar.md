<div align="center" dir="rtl">
  <a href="./RUNBOOK.md">
    <img src="https://img.shields.io/badge/Read_in-English_(Default)-3B82F6?style=for-the-badge" alt="English Version" />
  </a>
  <img src="https://img.shields.io/badge/Language-Arabic_%D8%A7%D9%84%D8%B9%D8%B1%D8%A8%D9%8A%D8%A9-22C55E?style=for-the-badge" alt="Arabic" />
  <br />
  <sub><a href="./RUNBOOK.md">English</a> · <strong>العربية</strong></sub>
</div>

---
# دليل التشغيل الميداني للمتجر (Operations Runbook)
**المشروع:** متجر جو ستور (JOE Store)  
**المنصة:** Vercel + Neon Lakebase PostgreSQL  

---

## 1. إجراءات النشر المباشر (Deployment Procedure)

1. **التحقق المحلي قبل النشر:**
   - تأكد من نجاح كافة الاختبارات المحلية:
     ```powershell
     node --test tests/*.test.mjs
     ```
   - تأكد من بناء حزمة الإنتاج دون أخطاء:
     ```powershell
     npm run build
     ```
2. **النشر عبر Git / GitHub:**
   - يتم النشر تلقائياً بمجرد عمل `git push origin main`.
   - تراقب منصة Vercel الفرع الرئيسي وتقوم ببناء ونشر المشروع تلقائياً إلى الرابط النهائي المعتمد.
3. **التحقق بعد النشر (Post-Deployment Smoke Test):**
   - افتح المتجر وتأكد من ظهور المنتجات وتحميل تطبيق الـ PWA.
   - تحقق من صحة مسار `/api/health` للتأكد من اتصال قاعدة البيانات.

---

## 2. إجراءات التراجع في الطوارئ (Rollback Procedure)

في حال حدوث أي خطأ غير متوقع في الإنتاج:
1. **التراجع الفوري عبر لوحة Vercel:**
   - الدخول إلى لوحة تحكم المشروع على Vercel -> تبويب `Deployments`.
   - اختيار النشر السابق المستقر (Instant Rollback) والضغط على `Promote to Production`.
2. **التراجع عبر Git:**
   ```powershell
   git revert HEAD
   git push origin main
   ```

---

## 3. النسخ الاحتياطي والاستعادة (Database Backup & Restore)

- **النسخ عبر Neon Console:**
  - تدعم قاعدة بيانات Neon استعادة البيانات لأي نقطة زمنية سابقة (Point-in-Time Recovery - PITR).
  - يمكن إنشاء فرع جديد (Branch) كنسخة احتياطية فورية قبل أي تعديل جذري.
- **النسخ الاحتياطي اليدوي للكتالوج:**
  - يتم استخدام سكريبت إدارة الكتالوج لحفظ نسخة كاملة من المنتجات في ملف JSON محلي:
    ```powershell
    node scripts/manage_catalog.mjs backup
    ```
  - تُحفظ النسخ الاحتياطية داخل مجلد `backups/` مصحوبة بالتاريخ والوقت.

---

## 4. تسوية المدفوعات وتأكيد الطلبات (Payment Reconciliation)

- **طرق الدفع المدعومة:**
  1. الدفع عند الاستلام (Cash on Delivery - COD): يمر الطلب مباشرة إلى مرحلة التجهيز.
  2. إنستاباي (InstaPay) ومحافظ الهاتف (فودافون كاش): يتم تعليق الطلب تلقائياً تحت حالة `Payment Hold` حتى يقوم المسؤول بالتحقق من استلام المبلغ على حساب المحل، ثم تحديث حالة الدفع إلى `verified` من لوحة الإدارة.
- **تنبيهات عدم التطابق:**
  - تمنع واجهة النظام شحن أي طلب غير مدفوع مالم يكن اختيار الدفع هو الدفع عند الاستلام، ولا يمكن تجاوز ذلك إلا بتسجيل سبب استثناء صريح من المدير العام.

---

## 5. خطة الاستجابة للحوادث والاتصال (Incident Response)

- **جهة الاتصال الفنية:** عبد الإله (Abdolailah)  
- **رقم الطوارئ والدعم:** `+201554826209`  
- **البريد الإلكتروني:** `abdolailah586@gmail.com`  
- **خطوات احتواء الحوادث الأمنية:**
  1. في حال الاشتباه في تسريب أي مفتاح بيئة (مثل `DATABASE_URL` أو كلمة مرور البريد)، يتم تدوير المفتاح وتحديثه فوراً في إعدادات Vercel Environment Variables وإعادة النشر.
  2. في حال حدوث هجمات إساءة استخدام أو طلبات مفرطة، يتم تفعيل قيود الحماية عبر Vercel Firewall.
