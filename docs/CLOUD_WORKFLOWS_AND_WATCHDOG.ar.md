<div align="center" dir="rtl">
  <a href="./CLOUD_WORKFLOWS_AND_WATCHDOG.md">
    <img src="https://img.shields.io/badge/Read_in-English_(Default)-3B82F6?style=for-the-badge" alt="English Version" />
  </a>
  <img src="https://img.shields.io/badge/Language-Arabic_%D8%A7%D9%84%D8%B9%D8%B1%D8%A8%D9%8A%D8%A9-22C55E?style=for-the-badge" alt="Arabic" />
  <br />
  <sub><a href="./CLOUD_WORKFLOWS_AND_WATCHDOG.md">English</a> · <strong>العربية</strong></sub>
</div>

---
<p align="center">
  <img src="assets/workflows-header.svg" alt="JOE Store — Antigravity Cloud Session Watchdog & GitHub Workflows" width="100%" />
</p>

<p align="center">
  <a href="../README.ar.md"><img src="https://img.shields.io/badge/%E2%AC%85_Back_to-JOE_Store_README-0F1626?style=for-the-badge&logoColor=FBBF24" alt="Back to README" /></a>
  <img src="https://img.shields.io/badge/Watchdog-Hourly_Cloud_Session-10B981?style=for-the-badge" alt="Hourly Watchdog" />
  <img src="https://img.shields.io/badge/Alerts-WhatsApp_Pro_(AR)-25D366?style=for-the-badge&logo=whatsapp&logoColor=white" alt="WhatsApp Alerts" />
  <img src="https://img.shields.io/badge/GitHub_Actions-4_Workflows-3B82F6?style=for-the-badge&logo=githubactions&logoColor=white" alt="4 GitHub Actions" />
  <img src="https://img.shields.io/badge/Security-Gitleaks_%7C_Semgrep_%7C_Trivy-F59E0B?style=for-the-badge&logoColor=080C14" alt="Security Scans" />
</p>

> **ملف متخصص ضمن وثائق [JOE Store](../README.ar.md)** — يشرح منظومة **المراقبة الحية، رسائل واتساب الفورية بالعامية/العربية الواضحة، جلسة Antigravity Cloud Session الساعية التي تفحص صحة المشروع وتصلح الكود وتدفع التحديثات/PRs تلقائياً، والـ 4 GitHub Actions Workflows**.

---

## كيف تعمل منظومة الحماية والشفاء الذاتي؟

```mermaid
%%{init: {'theme':'base','themeVariables':{'primaryColor':'#151F33','primaryTextColor':'#F8FAFC','primaryBorderColor':'#10B981','lineColor':'#F59E0B','secondaryColor':'#0F1626','tertiaryColor':'#062C22','background':'#080C14'}}}%%
flowchart TB
    subgraph LIVE["1 · رصد الأخطاء الحية (Real-Time Telemetry)"]
        U["👤 متصفح العميل\nclientWatchdog.ts\n+ ErrorBoundary"] --> API["/api/store\n(reportClientIncident)"]
        S["⚙️ السيرفر و Paymob\nو Sahl RPA والأمان"] --> MON["server/monitoring.ts\nrecordOperationalAlert\n(L1 + DB Dedupe)"]
        API --> MON
    end

    MON --> DB[("system_alerts\n(Neon PostgreSQL)")]
    MON --> WA["📲 WhatsApp Pro\nرسائل عربية مبسّطة\nبمستوى خطورة واضح"]
    MON -->|"critical + 15m cooldown"| DISP["🚨 watchdog-dispatch.yml\n(Emergency Triage)"]

    subgraph AGY["2 · Antigravity Cloud Session (كل ساعة)"]
        PROBE["GET /api/store?cron=watchdog-status\n(Bearer CRON_SECRET)"]
        DIAG["تحليل السبب الجذري في الريبو"]
        FIX["تعديل الكود + تشغيل الاختبارات\n+ Push Branch / PR تلقائي"]
        REPORT["ملخص الصحة والأعطال\nعلى واتساب كل ساعة"]
        PROBE --> DIAG
        DIAG -->|"لو في Bug حقيقي"| FIX
        DIAG --> REPORT
        FIX --> REPORT
    end

    DB --> PROBE
    DISP --> WA
    REPORT --> WA

    subgraph CI["3 · GitHub Actions (CI / Security / Backup)"]
        CI1["ci.yml\nAudit · TSC · Test · Build"]
        CI2["security-scan.yml\nGitleaks · Semgrep · Trivy"]
        CI3["backup-neon.yml\nDaily 02:00 UTC → Drive"]
    end

    FIX --> CI1
    FIX --> CI2
```

---

## 1. جلسة **Antigravity Cloud Session** (المراقب الساعي والشفاء الذاتي)

يعمل **المراقب السحابي (Hourly Cloud Automation Watchdog)** عبر جلسة سحابية مجدولة في **Antigravity** لمتابعة الإنتاج على مدار الساعة دون الحاجة لفتح جهاز شخصي:

### ماذا يفحص كل ساعة؟
يتصل السيشن بنقطة الفحص المحمية:

```http
GET https://www.joestore-eg.com/api/store?cron=watchdog-status
Authorization: Bearer <CRON_SECRET>
```

> نقطة `cron=watchdog-status` ممرّرة خصيصاً عبر [`middleware.js`](../middleware.js) فقط عند وجود ترويسة `Authorization` صالحة ويتم التحقق منها بـ `safeTokenMatches` داخل [`api/store.ts`](../api/store.ts).

وتُرجع تقريراً حياً يشمل:
1. **حالة المتجر وقاعدة البيانات وزمن الاستجابة (`dbLatencyMs`)**.
2. **التنبيهات المفتوحة (`openAlerts`)** من جدول `system_alerts` (أخطاء عميل، بطء صفحات، أخطاء API، أمان).
3. **حالة أتمتة سهل الكاملة (`sahl`)**:
   - عدد الأوردرات حسب الحالة (`orderCounts`)
   - الطلبات المتعثرة أو المعلقة لأكثر من 30 دقيقة (`problemOrders` — مع استبعاد الطلبات الملغاة)
   - عدد الأحداث العكسية غير المطبقة (`unappliedEventsCount`) وآخر حدث (`latestEventAt`)
   - نبض الوكيل المكتبي (`agentHeartbeat`: `agentId`, `branchId`, `sahlState`, `lastSeenAt`, `lastRunStatus`, `lastRunError`)
   - آخر 5 مراجعات ساعية (`recentAudits`)
   - الأوامر الفاشلة (`failedCommands`) والرصيد السالب في الفروع (`negativeBranchStockCount`)
4. **مؤشرات الأمان (`security`)**: محاولات تقييد المعدل النشطة (`activeRateLimitAlerts`) وبلاغات خرق البيانات المفتوحة (`openBreachReportsCount`).
5. **المهام الخلفية (`backgroundJobs`)**: توزيع حالات طوابير الإرسال (`whatsapp_dispatch`, `email_dispatch`, `erp_sync_webhook`).

### ماذا يفعل عند اكتشاف مشكلة أو باج؟
1. **التبليغ الفوري على واتساب**: يرسل رسالة عربية واضحة ومختصرة توضح حالة المتجر، عدد التنبيهات، هل توجد مشكلة في سهل أو لا، وهل تحتاج تدخلاً يدوياً.
2. **التحقيق والإصلاح التلقائي (Auto-Healing Code Push / PR)**:
   - يقرأ الكود داخل المستودع ويحدد السبب الجذري للمشكلة.
   - يطبق إصلاحاً آمناً ومحدود النطاق (أو تحسيناً للحد من التنبيهات الكاذبة/التكرار).
   - يشغّل فحوصات `tsc` واختبارات `node --test`.
   - ينشئ فرع إصلاح (`fix/auto-*`) ويدفع التحديثات ويفتح Pull Request (ليراجعه GitHub CI/Security Scans) ويبعث لك ملخصاً بما تم إصلاحه!

#### أمثلة حقيقية من سجل المشروع (`git log`)
- `fix(auto): expose Sahl agentHeartbeat and order_status in watchdog-status` (PR #3)
- `fix(auto): extend Sahl reconcile alert dedupe to 6h and use safeTokenMatches for cron=jobs` (PR #2)
- `fix(auto): allow authenticated cron=watchdog-status through edge middleware` (PR #1)
- `fix(watchdog): ignore background-tab/inflated LCP alerts and simplify Arabic wording` (`aa862aa`)
- `fix(security): auto-ensure and reconcile data_breach_reports schema at runtime` (`75a70bf`)

---

## 2. نظام التنبيهات الفورية المبسط عبر **WhatsApp Pro**

يتولى [`server/monitoring.ts`](../server/monitoring.ts) مع [`src/utils/clientWatchdog.ts`](../src/utils/clientWatchdog.ts) تحويل الأخطاء التقنية المعقدة إلى **رسائل عربية بسيطة وواضحة** مع مستوى خطورة (Badge) ونصيحة فورية:

| المصدر (`source`) | الشارة | معنى الرسالة التي تصلك على واتساب |
| :--- | :---: | :--- |
| `api.unhandledError` | `🚨 عاجل` | خطأ مفاجئ في الموقع — المراقب الساعي هيتابع ويبلغك |
| `legal.dataBreachReport` | `🚨 عاجل` | وصل بلاغ خصوصية أو أمان جديد يحتاج مراجعة خلال 48 ساعة |
| `sahl.orderSyncFailed` | `🔴 مهم` | طلب لم يُسجل في برنامج سهل — افتح سهل أو راجع الطلب |
| `client.react_crash` | `🔴 مهم` | صفحة قفلت بخطأ عند عميل (من `StoreErrorBoundary`) |
| `auth.bruteForceBlocked` | `🔴 أمان` | محاولة دخول فاشلة متكررة اتوقفت والحساب اتقفل مؤقتاً |
| `security.agentAuthFailed` | `🔴 أمان` | محاولة دخول غير مصرح بها على رابط سهل/الطباعة واترفضت |
| `sahl.commandFailed` | `🟡 تنبيه بسيط` | أمر لم يُنفذ على جهاز سهل — تأكد أن الجهاز والبرنامج شغالان |
| `sahl.reconcileIssues` | `🟡 متابعة` | طلبات نشطة متأخرة مع سهل (مُحماة بتقليل التكرار Dedupe 6 ساعات) |
| `client.js_error` / `client.unhandled_rejection` | `🟡 تنبيه بسيط` | خطأ صغير ظهر في متصفح عميل |
| `client.slow_page` / `perf.slowApi` | `🟡 تنبيه بسيط` | بطء لحظي في فتح صفحة (مع تجاهل التبويبات الخلفية وLCP المبالغ فيه) |
| `security.csrfBlocked` | `🟡 أمان` | طلب خارجي غير مصرح به اترفض تلقائياً |
| `security.botBlocked` | `🟢 حماية` | بوت أو برنامج سحب بيانات اتمنع (روتيني — لا يوجد خطر) |

> **منع الإزعاج (Anti-Spam Deduplication)**: يجمع النظام طبقتي Dedupe (ذاكرة L1 + فحص جدول `system_alerts` خلال نافذة زمنية)، إضافةً لتقييد إرسال تقارير العميل (`MAX_REPORTS_PER_PAGE = 5`) وفترة تبريد `15 دقيقة` قبل إعادة تشغيل `watchdog-dispatch.yml`.

---

## 3. الـ 4 GitHub Actions Workflows

| الملف | التوقيت / المُشغِّل | الخطوات والأدوات |
| :--- | :--- | :--- |
| **[`ci.yml`](../.github/workflows/ci.yml)** | `push` / `pull_request` على `main` و`staging` | `npm ci` ← `npm audit --omit=dev --audit-level=high` ← `npx tsc --noEmit` ← `npm test` (35 ملف اختبار) ← `npm run build` |
| **[`security-scan.yml`](../.github/workflows/security-scan.yml)** | `push` / `pull_request` + أسبوعياً الإثنين `04:00 UTC` | • **Gitleaks** (فحص تاريخ الريبو كاملاً لمنع تسريب أي أسرار)<br>• **Semgrep Core Gate** → رفع `semgrep-core.sarif` (`javascript`, `typescript`, `react`, `owasp-top-ten`)<br>• **Semgrep Deep Audit** → رفع `semgrep-deep.sarif` (`nodejs`, `python`, `secrets`, `sql-injection`, `xss`)<br>• **Trivy FS Scan** → رفع `trivy-results.sarif` (`vuln`, `misconfig`, `secret`)<br>• **Dependency & Hardening Suite** (`security-hardening`, `production-hardening`, `anti-scraping`, `realtime-watchdog`) |
| **[`backup-neon.yml`](../.github/workflows/backup-neon.yml)** | يومياً `02:00 UTC` (`04:00` بتوقيت القاهرة) + يدوي | • أخذ نسخة كاملة من Neon PostgreSQL (SQL + JSON + `manifest.json`) ورفع ZIP إلى Google Drive + تقرير واتساب<br>• فحص حصة Neon المجانية وإرسال إنذار ونسخة احتياطية إضافية عند تجاوز `80%`<br>• تصريف طابور المهام الخلفية عبر `GET /api/store?cron=jobs` |
| **[`watchdog-dispatch.yml`](../.github/workflows/watchdog-dispatch.yml)** | `workflow_dispatch` (يُستدعى تلقائياً من `triggerInstantAiWorkflow` عند التنبيهات `critical`) | يفحص `cron=watchdog-status` (أو قاعدة البيانات مباشرةً كبديل)، يلخّص السبب وعدد التنبيهات وحالة سهل، ويرسل تنبيهاً عاجلاً بالعربية إلى واتساب |

---

## 4. سكريبتات النسخ الاحتياطي والمراقبة والترحيل المحلية

| السكريبت / المشغّل | الوظيفة |
| :--- | :--- |
| [`scripts/backup_neon_to_drive.mjs`](../scripts/backup_neon_to_drive.mjs) · `run_backup.bat` | تصدير `dump.sql` + `tables/*.json` + `manifest.json` مضغوطة بـ `fflate` ZIP ورفعها إلى Google Drive مع ملخص واتساب (تستثني جدول `scraped_products` لتقليل الحجم) |
| [`scripts/monitor_neon_limits.mjs`](../scripts/monitor_neon_limits.mjs) · `run_neon_monitor.bat` | استعلام Neon API v2 لمراقبة **Egress (5 GiB)** و**Compute (100 CU-hrs)** و**Storage**، مع منع التكرار (شريحة كل 5%) وتشغيل Backup تلقائي عند تجاوز `NEON_ALERT_THRESHOLD_PCT` (الافتراضي `80%`) |
| [`scripts/migrate_neon_db.mjs`](../scripts/migrate_neon_db.mjs) | ترحيل كامل لقاعدة البيانات (المخطط، القيود، الفهارس، التسلسلات، والتحقق من عدد الصفوف) بين حسابات Neon |

---

## أسماء متغيرات البيئة / GitHub Secrets المطلوبة (بدون أي قيم سرية)

| الفئة | الأسماء |
| :--- | :--- |
| **قاعدة البيانات والمراقبة** | `DATABASE_URL` · `CRON_SECRET` · `NEON_API_KEY` · `NEON_PROJECT_ID` · `NEON_ALERT_THRESHOLD_PCT` |
| **Google Drive Backups** | `GOOGLE_DRIVE_CREDENTIALS_JSON` · `GOOGLE_DRIVE_TOKEN_JSON` · `GOOGLE_DRIVE_BACKUP_FOLDER` |
| **تنبيهات WhatsApp Pro** | `WHATSAPP_CRM_URL` · `WHATSAPP_CRM_EMAIL` · `WHATSAPP_CRM_PASSWORD` · `WHATSAPP_CRM_TO` |
| **استدعاء طوارئ GitHub** | `GITHUB_WATCHDOG_TOKEN` (أو `GH_WATCHDOG_TOKEN`) · `GITHUB_WATCHDOG_REPO` · `GITHUB_WATCHDOG_WORKFLOW` · `GITHUB_WATCHDOG_REF` · `WATCHDOG_DISPATCH_COOLDOWN_MS` |

> [!CAUTION]
> **أمان الأسرار:** لا تُكتب أي مفاتيح أو كلمات مرور أو توكنات داخل المستودع أو ملفات التوثيق. يتم تخزينها حصرياً داخل **Vercel Environment Variables** و**GitHub Repository Secrets** وملف `.env` المحلي المستثنى في `.gitignore`.

---

<p align="center">
  <a href="../README.ar.md">🏠 الرئيسية</a> ·
  <a href="SAHL_AUTOMATION.ar.md">🖥️ أتمتة سهل</a> ·
  <a href="ADMIN_DASHBOARD.ar.md">🧭 لوحة الإدارة</a> ·
  <a href="ADVANCED_FEATURES.ar.md">✨ المميزات الفريدة</a>
</p>
