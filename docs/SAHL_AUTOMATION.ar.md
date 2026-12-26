<div align="center" dir="rtl">
  <a href="./SAHL_AUTOMATION.md">
    <img src="https://img.shields.io/badge/Read_in-English_(Default)-3B82F6?style=for-the-badge" alt="English Version" />
  </a>
  <img src="https://img.shields.io/badge/Language-Arabic_%D8%A7%D9%84%D8%B9%D8%B1%D8%A8%D9%8A%D8%A9-22C55E?style=for-the-badge" alt="Arabic" />
  <br />
  <sub><a href="./SAHL_AUTOMATION.md">English</a> · <strong>العربية</strong></sub>
</div>

---
<p align="center">
  <img src="assets/sahl-header.svg" alt="JOE Store — Sahl Desktop RPA & Sync Studio" width="100%" />
</p>

<p align="center">
  <a href="../README.ar.md"><img src="https://img.shields.io/badge/%E2%AC%85_Back_to-JOE_Store_README-0F1626?style=for-the-badge&logoColor=FBBF24" alt="Back to README" /></a>
  <img src="https://img.shields.io/badge/Workflows-16_Built--in-3B82F6?style=for-the-badge" alt="16 Workflows" />
  <img src="https://img.shields.io/badge/RPA_Tools-28_Actions-F59E0B?style=for-the-badge&logoColor=080C14" alt="28 Tools" />
  <img src="https://img.shields.io/badge/DB_Tables-8_Synced-10B981?style=for-the-badge" alt="8 DB Tables" />
  <img src="https://img.shields.io/badge/Sync-Bidirectional-8B5CF6?style=for-the-badge" alt="Bidirectional" />
</p>

> **ملف متخصص ضمن وثائق [JOE Store](../README.ar.md)** — يشرح محرك الأتمتة الكامل والتحكم الفعلي في برنامج **سهل المكتبي (`Sahl.exe`)** ومزامنته في الاتجاهين مع قاعدة بيانات المتجر السحابية، بالإضافة إلى جسر الـ Webhook المباشر.

---

## نظرة عامة على النظام

بدلاً من الاكتفاء بمتجر إلكتروني معزول أو إدخال الفواتير يدوياً مرتين، يمتلك **JOE Store** محرك **RPA مكتبي متكامل ثنائي الاتجاه** (`server/sahlDesktop.js` + `src/pages/admin/SahlSyncStudio.tsx`) يعمل كجسر ذكي بين:

- **السحابة (JOE Store / Neon PostgreSQL)**
- **جهاز الكاشير أو اللابتوب داخل المحل (`Sahl.exe`)**
- **أكثر من فرع** (`retail_main` للفرع الأساسي/الأونلاين و`wholesale` لفرع الجملة)

مع **حماية ضد التكرار (Echo Suppression)** و**توحيد هوية العملاء (Deduplication)** و**تحديث لحظي لحالة الوكيل (`agent_heartbeat`)** ومراجعة تلقائية كل ساعة.

```mermaid
%%{init: {'theme':'base','themeVariables':{'primaryColor':'#151F33','primaryTextColor':'#F8FAFC','primaryBorderColor':'#3B82F6','lineColor':'#F59E0B','secondaryColor':'#0F1626','tertiaryColor':'#1B2742','background':'#080C14'}}}%%
flowchart LR
    A["🛒 JOE Store\n(Orders / Products / Stocktake)"] --> B["☁️ server/sahlDesktop.js\n+ sahl_desktop_orders"]
    B -->|"Pull (x-sahl-agent-token)"| C["💻 Windows Desktop Agent\n(Lock Input · Topmost Focus)"]
    C -->|"GUI RPA (F9 / F10 / F11)"| D["🖥️ Sahl.exe\n(Sale · Return · Purchase · Stocktake)"]
    D -->|"Reverse Read (Ctrl+A/C)"| C
    C -->|"Outbox Events\n(Echo Window Guard)"| E["🔄 sahl_desktop_events\n+ Branch Stock Engine"]
    E -->|"Recompute Stock & Balances"| A
    B -.->|"HMAC-SHA256 Fallback"| F["🔗 server/erpSync.js\n(External ERP Webhook)"]
```

---

## الملفات الأساسية للنظام

| الملف | الدور |
| :--- | :--- |
| [`server/sahlDesktop.js`](../server/sahlDesktop.js) | المحرك الخلفي: تعريف الـ 28 أداة، الـ 16 Workflow، جداول قاعدة البيانات الـ 8، تقسيم الفروع، مطابقة العملاء والباركود، منع الصدى، والمراجعة الساعية |
| [`src/pages/admin/SahlSyncStudio.tsx`](../src/pages/admin/SahlSyncStudio.tsx) | واجهة **Sahl Sync Studio** داخل لوحة الإدارة (`?section=sahl`) بـ 6 تبويبات كاملة ومحرر خطوات مرئي |
| [`server/erpSync.js`](../server/erpSync.js) | جسر Webhook فوري موقّع بـ `HMAC-SHA256` (`x-joe-sync-signature`) مع إعادة محاولة عبر `background_jobs` عند الفشل |
| [`api/store.ts`](../api/store.ts) | بوابة RPC المحمية لتبادل أوامر الوكيل (`x-sahl-agent-token`)، استقبال النبض (`agent_heartbeat`)، وتنفيذ إجراءات لوحة الإدارة |
| [`tests/sahl-desktop-sync.test.mjs`](../tests/sahl-desktop-sync.test.mjs) · [`tests/erp-sync.test.mjs`](../tests/erp-sync.test.mjs) | اختبارات آلية لتدفقات المزامنة ومنع الصدى والحماية |

---

## التبويبات الـ 6 داخل `Sahl Sync Studio`

| التبويب | المعرّف | الوظيفة |
| :--- | :---: | :--- |
| **محرر المهام والخطوات** | `builder` | إنشاء/تعديل/إعادة ترتيب/تفعيل/تعطيل أي خطوة RPA داخل أي Workflow مع نافذة إضافة أدوات جاهزة ومتغيرات ديناميكية |
| **الطلبات ومختبر السيناريوهات** | `orders` | متابعة حالة كل أوردر مرسل لسهل + تشغيل سيناريوهات اختبار مخصصة (دفع كامل، جزئي، فرع الجملة، تحويل داخلي، إلخ) |
| **المزامنة العكسية (سهل → جو ستور)** | `reverse` | استعراض وتطبيق أحداث المخزون والأسعار والفواتير والأرصدة والخزينة القادمة من برنامج سهل بدون أي Loop |
| **الفروع والباركود والمطابقة** | `branches` | إدارة الفروع (`retail_main` و`wholesale`)، ربط باركود الكرتونة/المصنع (`sahl_item_aliases`)، تحويلات البضاعة الداخلية (`sahl_branch_transfers`)، ودمج العملاء المكررين |
| **المراجع التلقائي كل ساعة** | `audit` | سجل تقارير `sahl_desktop_audits` وإطلاق مراجعة فورية لأي طلبات ناقصة أو معلّقة أو فاشلة |
| **الحماية والخزائن والاتصال** | `settings` | إدارة توكن الوكيل (`x-sahl-agent-token`)، مراقبة حالة الاتصال الحية (`agent_heartbeat` — Online خلال آخر 25 ثانية)، وضبط الخزائن والتوقيتات |

### المتغيرات الديناميكية المدعومة داخل القوالب

```text
{{orderNumber}}   {{customerName}}   {{customerPhone}}   {{customerAddress}}
{{paymentMethod}} {{paidAmount}}     {{remainingAmount}} {{totalAmount}}
{{targetAccountName}}                {{defaultOnlineCustomer}}               {{notes}}
```

---

## الـ 16 Workflow الجاهزة (`DEFAULT_SAHL_WORKFLOWS`)

| # | المعرّف (`id`) | المهمة | المُشغِّل (`trigger`) |
| :-: | :--- | :--- | :--- |
| 1 | `launch_and_login` | تشغيل `Sahl.exe` والضغط على «تجربة سهل» وتسجيل الدخول ورفعه Topmost وفتح البيع | `manual_or_precheck` |
| 2 | `sale_full_payment` | فاتورة بيع مدفوعة بالكامل تحت حساب عميل أونلاين موحّد + تفاصيل العميل في الملاحظات + F11/F9/F10 | `order_full_payment` |
| 3 | `sale_partial_credit` | فاتورة بيع بدفع جزئي/آجل مع إنشاء حساب عميل حقيقي وتقسيم المبلغ في F11 | `order_partial_or_credit` |
| 4 | `cancel_sales_invoice` | البحث عن فاتورة البيع برقمها، التحقق منها، وحذفها لاسترجاع المخزون مع منع الصدى | `order_cancelled` |
| 5 | `sales_return` | فتح تبويب `مرتجع بيع \| جديد` لإرجاع أصناف محددة دون حذف الفاتورة الأصلية | `order_return` |
| 6 | `purchase_invoice` | فتح تبويب `شراء \| جديد` لتسجيل توريد بضاعة جديدة من الموردين | `purchase_restock` |
| 7 | `stocktake_count` | فتح تبويب `جرد مخزن \| جديد` لإرسال الكمية الفعلية المطلقة من لوحة الإدارة لسهل | `stocktake` |
| 8 | `create_sahl_item` | إضافة صنف جديد تلقائياً داخل شاشة البضاعة مع التحقق لمنع التكرار | `create_item` |
| 9 | `update_sahl_item` | تحديث سعر أو اسم أو حالة تفعيل صنف موجود في سهل عند تعديله في المتجر | `update_item` |
| 10 | `delete_sahl_item` | حذف صنف من سهل (وإذا كان مرتبطاً بفواتير يتحول تلقائياً إلى غير نشط) | `delete_item` |
| 11 | `reverse_sahl_to_server` | مزامنة عكسية دورية تقرأ البضاعة والفواتير والأرصدة والخزينة وترفعها عبر Outbox | `schedule_reverse` |
| 12 | `purchase_return` | فتح `مرتجع شراء \| جديد` لرد بضاعة تالفة أو زائدة للمورد | `purchase_return` |
| 13 | `stock_adjust` | فتح `تسوية مخزن \| جديد` لتسجيل عجز أو تالف أو هدية أو زيادة | `stock_adjust` |
| 14 | `transfer_out_wholesale` | صرف تحويل داخلي من فرع الجملة للقطاعي على حساب داخلي (مثل «حساب الشيخ») | `transfer_out` |
| 15 | `transfer_in_retail` | استلام تحويل داخلي في الفرع الأساسي كفاتورة شراء دون المساس بأسعار الجملة | `transfer_in` |
| 16 | `hourly_reconcile` | المراجعة الساعية التلقائية (Supervisor) لاستعادة أي أوردر ناقص أو معلّق | `schedule_hourly` |

---

## كتالوج الـ 28 أداة تحكم (`SAHL_TOOL_CATALOG`)

<details>
<summary><strong>اضغط لعرض جميع الأدوات الـ 28 مصنفة حسب الفئة</strong></summary>

| الفئة | الأدوات |
| :--- | :--- |
| **البرنامج والحماية (6)** | `ensure_sahl_running` · `click_trial_button` · `login_sahl` · `force_focus_sahl` (Topmost) · `lock_user_input` (قفل الماوس والكيبورد مؤقتاً مع زر طوارئ `Ctrl+Alt+Esc`) · `unlock_user_input` |
| **التبويبات والحسابات (3)** | `open_tab` (11 تبويب: بيع، مرتجع بيع، شراء، مرتجع شراء، تسوية، جرد، حسابات، بضاعة، خزينة، فواتير، رئيسية) · `ensure_customer` · `ensure_item` |
| **الإلغاء والمرتجعات (1)** | `find_and_delete_sale_invoice` |
| **الفاتورة والأصناف (4)** | `add_order_items` · `add_single_item` · `set_invoice_account` · `set_invoice_notes` |
| **الدفع والحفظ (4)** | `open_payment_f11` · `apply_payment_split` (`order` / `full_cash` / `full_credit`) · `save_invoice_f9` (بدون طباعة) · `new_invoice_f10` |
| **المزامنة العكسية (5)** | `sync_items_from_sahl` · `sync_invoices_from_sahl` · `sync_accounts_from_sahl` · `sync_treasury_from_sahl` · `flush_reverse_outbox` |
| **أدوات عامة (3)** | `click_button_by_text` · `dismiss_popups` · `wait_seconds` |
| **السيرفر والمراجعة (2)** | `send_server_ack` · `run_reconcile` |

</details>

---

## المميزات الهندسية الذكية داخل محرك سهل

### 1. إدارة الفروع المتعددة وتوزيع الطلبات (Split-Branch Allocation)
- تعريف فرعين افتراضيين في `DEFAULT_SAHL_BRANCHES`:
  - **`retail_main`** (`primary_online`): استقبال طلبات الأونلاين + دمج المخزون مع المتجر.
  - **`wholesale`** (`inventory_only`): دمج المخزون فقط وحماية أسعار الجملة من الكتابة على المتجر.
- دالة `splitOrderItemsAcrossBranches` تقسّم الأوردر تلقائياً بين الفروع عند نقص الكمية في فرع واحد.
- `autoSettleInTransitTransfers` تسوّي التحويلات الداخلية قيد التنقل تلقائياً عند ظهور زيادة مطابقة في الفرع المستلم، مع تجاهل الحسابات الداخلية (`حساب الشيخ`، `صاحب المحل`، `تحويل بين الفروع`).

### 2. منع الصدى والـ Infinite Loops (Linked Echo Window)
- دالة `computeLinkedEchoWindow(intervalSeconds)` تربط مدة نافذة تجاهل الصدى تلقائياً بمعدل المزامنة العكسية.
- كل فاتورة أو حذف أو جرد ينفذه البوت يسجّل رقمها لمنع إعادة استيرادها كحركة جديدة في المتجر، مع حفظ الأحداث المؤجلة وإعادة تشغيلها بعد انتهاء المهمة عبر `replayDeferredReverseEventsForJob`.

### 3. مطابقة الباركود والعملاء (Identity & Alias Resolution)
- **الباركود**: `isRealManufacturerBarcode` يفصل باركود المصنع/الكرتونة الحقيقي عن الأكواد الداخلية (`prod-`, `sku-`, `joe-`) ويربطه بالمنتج عبر `sahl_item_aliases`.
- **توليد باركود GS1-20 داخلي**: للمنتجات التي ليس لها باركود مصنع (تفاصيله في [المميزات الهندسية الفريدة](ADVANCED_FEATURES.ar.md)).
- **العملاء**: `normalizeEgyptianPhone` + `normalizeArabicName` + **مسافة التحرير (Edit Distance ≤ 2)** لمنع إنشاء حسابات عملاء مكررة داخل سهل.

### 4. المزامنة التلقائية لأحداث الكتالوج
- إضافة منتج جديد ← تلقائياً تضع `create_item` + جرد ابتدائي في الطابور (`enqueueNewProductsToSahlDesktop`).
- تعديل منتج ← تلقائياً تضع `update_item` (`enqueueProductUpdatesToSahlDesktop`).
- حذف/تعطيل منتج ← تلقائياً تضع `delete_item` (`enqueueProductDeleteToSahlDesktop`).

---

## جداول قاعدة البيانات الـ 8 الخاصة بسهل

| الجدول | الغرض |
| :--- | :--- |
| `sahl_desktop_orders` | طابور أوامر الفواتير والجرد والأصناف المرسلة للوكيل وحالتها (`pending` / `claimed` / `done` / `failed`) |
| `sahl_desktop_events` | الأحداث القادمة من المزامنة العكسية (مخزون، أسعار، فواتير، أرصدة، خزينة) وحالة تطبيقها |
| `sahl_desktop_commands` | أوامر تحكم يدوية فورية موجهة للوكيل |
| `sahl_desktop_audits` | سجل نتائج المراجعة التلقائية كل ساعة (`still_pending`, `still_failed`, `requeued_stuck`) |
| `sahl_item_aliases` | ربط باركود المصنع/الكرتونة بمنتجات المتجر لكل فرع |
| `sahl_customer_aliases` | ربط ومنع تكرار هويات العملاء بين المتجر وسهل |
| `sahl_branch_items` | رصيد وسعر كل صنف داخل كل فرع بشكل مستقل |
| `sahl_branch_transfers` | سجل تحويلات البضاعة الداخلية بين الجملة والقطاعي |

---

## الأمان ومتغيرات البيئة (أسماء فقط بدون قيم)

- **المصادقة بين الوكيل والسيرفر**: تمرير توكن `x-sahl-agent-token` (≥ 16 حرفاً) يُمرر عبر `middleware.js` ويتحقق منه `api/store.ts`.
- **توليد التوكن**: متاح من تبويب `الحماية والخزائن والاتصال` عبر `regenerateSahlAgentToken`.
- **حماية المراقبة**: تكامل كامل مع [المراقب الساعي والإنذارات](CLOUD_WORKFLOWS_AND_WATCHDOG.ar.md) عبر `cron=watchdog-status` الذي يكشف `agentHeartbeat` و`problemOrders` مع استثناء الطلبات الملغاة.
- **جسر الـ ERP الاحتياطي (`server/erpSync.js`)**: يحتاج المتغيّرين `JOE_SAHL_ERP_WEBHOOK_URL` (أو `ERP_SYNC_WEBHOOK_URL`) و`SYNC_WEBHOOK_SECRET` (أو `JOE_SAHL_SYNC_SECRET`).

---

<p align="center">
  <a href="../README.ar.md">🏠 الرئيسية</a> ·
  <a href="ADMIN_DASHBOARD.ar.md">🧭 لوحة الإدارة</a> ·
  <a href="CLOUD_WORKFLOWS_AND_WATCHDOG.ar.md">🤖 أتمتة السحابة والمراقب</a> ·
  <a href="ADVANCED_FEATURES.ar.md">✨ المميزات الفريدة</a>
</p>
