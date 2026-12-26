<div align="center" dir="rtl">
  <a href="./WHATSAPP_AI_SALES_AGENT.md">
    <img src="https://img.shields.io/badge/Read_in-English_(Default)-3B82F6?style=for-the-badge" alt="English Version" />
  </a>
  <img src="https://img.shields.io/badge/Language-Arabic_%D8%A7%D9%84%D8%B9%D8%B1%D8%A8%D9%8A%D8%A9-22C55E?style=for-the-badge" alt="Arabic" />
  <br />
  <sub><a href="./WHATSAPP_AI_SALES_AGENT.md">English</a> · <strong>العربية</strong></sub>
</div>

---

# 🤖 مساعد المبيعات الذكي على واتساب (WhatsApp AI Sales Agent)

> **مدير مبيعات ذكي كامل (Production-Ready)** مربوط مباشرةً بقاعدة بيانات **JOE Store (Neon PostgreSQL + pgvector)** ومنصة **WhatsApp Pro CRM (Baileys)**، ويُدار بالكامل من لوحة الإدارة داخل الموقع (`AiSalesAgentAdminSection`) مع تتبّع لحظي لكل محادثة وأداة وتوكن وتكلفة عبر **LangSmith**.

---

## 📌 نظرة سريعة على القدرات الأساسية

- **ردود مبيعات ذكية بالعامية المصرية:** مصممة وفق منهجيات المبيعات العالمية (**SPIN Selling** · **Never Split the Difference** · **LAER** · **Influence** · **The Challenger Sale** · **Gap Selling** · **Strategic Silence**) عبر **18 Sales Playbook** في الـ RAG.
- **ربط حيّ 100% بقاعدة البيانات وإعدادات المتجر:**
  - الأسعار والمخزون والضمان وأسعار الشحن لـ **27 محافظة مصرية** تُقرأ لحظياً من قاعدة البيانات (ممنوع التخمين أو الاعتماد على الإنترنت في السعر أو الضمان أو التوصيل).
  - السياسات (`store_policies`: الشحن المجاني، طرق الدفع المفعلة في Checkout، سياسة العربون، مواعيد العمل) تُولَّد ديناميكياً من `settings` الحية في **كل رسالة** — فأي تغيير في الأدمن داشبورد ينعكس فوراً في الرسالة التالية بدون أي تأخير RAG.
- **إغلاق الصفقات بروابط سلة جاهزة (`/cart?c=TOKEN`):** يجمع المنتجات والكميات والمواصفات ويولّد رابط سلة محفوظ على السيرفر (`ai_agent_cart_links`) — السيرفر يعيد حساب الأسعار والمخزون والشحن والكوبونات لحظة الفتح (لا يثق أبداً بأي سعر مرسَل من العميل).
- **البحث على الإنترنت للمواصفات الفنية فقط (Tavily):** مثل مقاومة الماء أو سعة البطارية، مع حظر صارم عبر `isWebSearchQueryAllowed` على أي استعلام يخص السعر أو الشحن أو الضمان أو التوفر أو الدفع أو الكوبونات.
- **دعم الوسائط المتعددة (Multimodal):**
  - **الفويسات الصوتية:** تفريغ دقيق باللهجة المصرية عبر **Groq Whisper (`whisper-large-v3-turbo`)**.
  - **الصور وإيصالات الدفع:** تحليل عبر Vision Failover (`product_photo` للبحث عن المنتج المشابه / `payment_receipt` للتحويل الفوري للمراجعة البشرية بدون تأكيد تلقائي للدفع أبداً).
  - **مشاركة الموقع (Location Pin):** استخراج المحافظة تلقائياً من العنوان أو إحداثيات GPS لحساب الشحن الفوري.
  - **رسائل الـ Nudge والمنشن (`.` / `؟`):** يربط الرد بالرسالة المقتبسة (`replyToMessageId`)، ويجمع الرسائل المتتالية السريعة عبر Atomic SQL Debouncing (`2s`) بدون Redis.
- **تنبيهات المنتجات الناقصة (Restock Requests):** يسجل أي طلب غير متوفر في `ai_agent_stock_requests` ويرسل تنبيه واتساب فعلي لصاحب المحل (مع Dedup لمدة ساعة)، ويُمنع منعاً باتاً من اختراع موعد لتوفر المنتج.
- **حماية الخصوصية والأمان (Multi-Layer Guardrails):**
  - منع تام لأي عميل من الاستعلام عن أوردر شخص آخر أو رقم هاتف مختلف (`detectOtherCustomerOrderProbe` + ربط `get_customer_context_and_orders` بالهاتف الموثق فقط).
  - حماية من الـ Prompt Injection باللغتين العربية والإنجليزية.
  - فلتر ضد تسريب الـ JSON المقطوع (`looksLikeRawJsonPayload` + استخراج النص السليم من `parseStructuredReplies`).
  - منع روابط المنتجات المسمّاة خطأً كروابط سلة (`hasFakeCartLinkLabel`).
  - حماية ضد إيقاف البوت بالخطأ من رسائل النظام/الواتش دوج/الطلبات (`autoReplied: true` + `isAutomatedSystemBroadcast`).
  - تذكير تلقائي للسلات المتروكة بقناتين: واتساب لمن يملكون رقم هاتف موثّق، وإشعارات المتصفح الاختيارية للزوار المجهولين.

---

## 🏗️ المعمارية وتدفق الرسالة

```mermaid
flowchart LR
    WA["عميل واتساب"] --> CRM["WhatsApp Pro CRM (Baileys)"]
    CRM -->|"POST /api/whatsapp-ai?action=webhook\nX-WAPro-Signature (HMAC-SHA256)"| API["api/whatsapp-ai.ts"]
    API --> DEB["Atomic SQL Debounce (2s)"]
    DEB --> ENG["server/aiAgent/engine.ts"]
    ENG --> RAG["Hybrid RAG\n(pgvector HNSW + pg_trgm + Live Settings)"]
    ENG --> LLM["Multi-Provider Failover Pool\n(Gemini → Groq → Requesty → OpenRouter)"]
    ENG --> TOOLS["10 Live DB & Spec Tools"]
    TOOLS --> DB[("Neon PostgreSQL")]
    TOOLS --> TAV["Tavily Specs Search"]
    ENG --> GUARD["Price / ETA / Cart / JSON Guardrails"]
    ENG --> LS["LangSmith Tracer\n(messages + tools + usage_metadata)"]
    GUARD --> CRM
    CRM --> WA
```

### وحدات السيرفر (`server/aiAgent/` — 9 ملفات)

| الملف | المسؤولية |
| :--- | :--- |
| [`server/aiAgent/config.ts`](../server/aiAgent/config.ts) | إعدادات الإيجنت، `DEFAULT_SYSTEM_PROMPT`، `resolveActiveLlmTargets`، إخفاء الأسرار وحفظها عند التعديل الجزئي (`openrouter_temperature: 0.15`, `openrouter_max_tokens: 4096`) |
| [`server/aiAgent/schema.ts`](../server/aiAgent/schema.ts) | إنشاء الجداول تلقائياً (`ensureAiAgentSchema`) وإحصائيات لوحة الإدارة (`getAiAgentAnalytics`) |
| [`server/aiAgent/engine.ts`](../server/aiAgent/engine.ts) | حلقة الأدوات (5 جولات)، Failover ذكي (`429` + `60s` cooldown على `503/529`)، Greeting Fast-Path، `parseStructuredReplies` + حماية الـ JSON المقطوع، وإنقاذ رابط السلة (`cart_rescue_after_llm_error`) |
| [`server/aiAgent/rag.ts`](../server/aiAgent/rag.ts) | Hybrid RAG (`pgvector` `768d` + `pg_trgm`)، ربط حي بجدول `products`، توليد `store_policies` لحظياً من `settings`، ومزامنة `syncSingleProductToRag` عند تعديل أي منتج |
| [`server/aiAgent/tools.ts`](../server/aiAgent/tools.ts) | الـ **10 أدوات** الحية (`search_products`, `get_product_details`, `find_alternatives_and_complements`, `get_shipping_info`, `get_store_policies_and_payment`, `get_customer_context_and_orders`, `create_cart_link`, `record_stock_request`, `request_human_handoff`, `web_search_product_specs`) |
| [`server/aiAgent/guardrails.ts`](../server/aiAgent/guardrails.ts) | كشف Prompt Injection، حظر بحث النت عن الأسعار، خصوصية الطلبات، حظر مواعيد التوفر الوهمية، `hasFakeCartLinkLabel`، `isAutomatedSystemBroadcast`، والتحقق من الأسعار (`verifyGroundedPrices`) |
| [`server/aiAgent/media.ts`](../server/aiAgent/media.ts) | تفريغ الصوت (Groq Whisper)، تحليل الصور والإيصالات (Vision Failover)، وتحديد المحافظة من الموقع الجغرافي (GPS) |
| [`server/aiAgent/langsmith.ts`](../server/aiAgent/langsmith.ts) | تتبّع REST بدون مكتبات خارجية (`POST /runs/batch`)، دعم مناطق US/EU/AWS، روابط Trace حقيقية بـ UUIDs، وتسجيل كامل لـ `messages` و`tool_calls` و`usage_metadata` |
| [`server/aiAgent/salesPlaybookSeed.ts`](../server/aiAgent/salesPlaybookSeed.ts) | الـ 18 Sales Playbook المستخلصة من كتب المبيعات والتفاوض |

---

## 🗄️ قاعدة البيانات (Migrations)

تمت إضافة ملفي migration في [`migrations/`](../migrations/):

1. [`20261226_ai_sales_agent.sql`](../migrations/20261226_ai_sales_agent.sql):
   - `ai_agent_conversations` (حالة المحادثة، الـ debounce lock، المحافظة المفضلة، إيقاف البوت)
   - `ai_agent_messages` (السجل الكامل، نوع الوسائط، metadata الاقتباس والتفريغ الصوتي)
   - `ai_agent_runs` (اللوجز الكاملة، الأدوات المستدعاة، `fallback_attempts`، `guardrail_flags`، التوكنز، التكلفة، `latency_ms`، رابط LangSmith)
   - `ai_agent_cart_links` (رموز السلة الجاهزة — تحتوي `product_id/quantity/color/storage` فقط بدون أسعار)
   - `ai_agent_stock_requests` (طلبات المنتجات الناقصة)
   - `ai_agent_cart_reminders` (منع تكرار تذكيرات السلات المتروكة)
2. [`20261226_ai_rag_system.sql`](../migrations/20261226_ai_rag_system.sql):
   - تفعيل امتدادَي `vector` و`pg_trgm`
   - جدول `ai_rag_chunks` بمتجهات `vector(768)` من `gemini-embedding-001` وفهرس HNSW (`vector_cosine_ops`) وفهارس GIN ثلاثية الحروف (`gin_trgm_ops`) مع `content_hash` (SHA-256) للتحديث التزايدي.

---

## 🔌 نقطة النهاية الموحّدة (`api/whatsapp-ai.ts`)

للبقاء داخل حد الـ **12 Serverless Function** في خطة Vercel Hobby (`9` ملفات داخل `api/` + `middleware.js` = `10`)، جُمِعت كل مسارات الإيجنت داخل [`api/whatsapp-ai.ts`](../api/whatsapp-ai.ts) مع استثنائها من درع `botShield`:

| النوع | المسار (`?action=...`) | الحماية |
| :--- | :--- | :--- |
| عام (Storefront) | `GET ?action=resolve-cart&token=...` | التحقق من صحة الرمز + إعادة تسعير حيّة من DB |
| Webhook | `POST ?action=webhook` | توقيع HMAC-SHA256 عبر `X-WAPro-Signature` (`timingSafeEqual`) |
| Cron | `POST/GET ?action=followup-cron` | `Authorization: Bearer <CRON_SECRET>` (`timingSafeEqual`) |
| Admin (6 تبويبات) | `getConfig`, `saveConfig`, `syncWebhookToCrm`, `testConnections`, `listConversations`, `getConversation`, `toggleConversationPause`, `sendManualReply`, `listRuns`, `getAnalytics`, `listStockRequests`, `updateStockRequestStatus`, `getRagOverview`, `syncRag`, `upsertRagCustom`, `deleteRagCustom`, `simulateChat` | Session + صلاحية RBAC `ai_agent` + `sameOrigin` |

---

## 🎛️ التحكم من لوحة الإدارة (`AiSalesAgentAdminSection`)

يظهر الإيجنت كقسم مستقل محمي بصلاحية `ai_agent` داخل لوحة الإدارة (مجموع **27 قسماً**) عبر [`src/pages/admin/AiSalesAgentAdminSection.tsx`](../src/pages/admin/AiSalesAgentAdminSection.tsx) بـ 6 تبويبات:

1. **نظرة عامة والإحصائيات (`overview`)** — مؤشرات الأداء واختبار كل الخدمات ومزامنة الـ Webhook مع CRM.
2. **الإعدادات والمفاتيح (`settings`)** — الوضع (`live_all` / `sandbox_whitelist` / `keyword_trigger`)، زمن الـ debounce (`2s`)، مدة الإيقاف عند الرد البشري (`30m`)، **مسبح مزودي LLM متعدد الأولويات** (حتى 30 مدخلاً: Gemini / Groq / Requesty / OpenRouter / Custom مع إخفاء الأسرار)، LangSmith، Tavily، برومبت مدير المبيعات، والأكواد المسموح مشاركتها (`allowed_coupon_codes` — **فارغة افتراضياً** لحين السماح صراحةً).
3. **الـ RAG وكتب المبيعات (`rag`)** — إحصائيات التضمين لكل مجموعة، المزامنة التزايدية، وإضافة/تعديل المعرفة الخاصة بالمتجر.
4. **صندوق المحادثات الحي (`inbox`)** — عرض المحادثات حسب المرحلة، الرد اليدوي (يوقف البوت مؤقتاً)، استئناف/إيقاف البوت، وإدارة طلبات المنتجات الناقصة.
5. **ساحة الاختبار (`simulator`)** — تجربة حية بدون إرسال لواتساب، تعرض مصادر الـ RAG، الأدوات المستدعاة، تنبيهات الـ Guardrails، التوكنز، الزمن، ورابط LangSmith المباشر.
6. **اللوجز وطلبات التوفر (`logs`)** — سجل `ai_agent_runs` الكامل مع محاولات الـ Failover والتكلفة وروابط التتبع.

كما تمت ترقية البحث العميق داخل لوحة الإدارة ([`src/pages/admin/adminSearchIndex.ts`](../src/pages/admin/adminSearchIndex.ts)) للبحث داخل كل الإعدادات عبر جميع الـ 27 صفحة مع تطبيع الهمزات والتاء المربوطة، والانتقال المباشر للعنصر مع وميض تمييز بصري (مثل الوصول الفوري لخيار `تفعيل الشحن المجاني`).

---

## ⚙️ ترتيب الأولويات وأحدث التحسينات التشغيلية

- **أولوية الموديلات الحالية:** `gemini-3-flash-preview` (الأولوية الأولى — رد سريع وعربي دقيق بدون هلوسة عند `temperature: 0.15` و`max_tokens: 4096`) ← `gemini-3.5-flash-lite` ← `gemini-3.8-flash` (مع تبريد `60s` على مستوى الموديل عند `503/529`) ← **Groq** ← **Requesty** ← **OpenRouter**.
- **قواعد الدفع والشحن الحيّة:** متزامنة 100% مع مفاتيح صفحة `Checkout.tsx`:
  - لا يوجد دفع عند الاستلام بدون عربون الشحن عندما يكون `deposit.allowCod === false`.
  - لا يعرض **InstaPay** عندما يكون `payment_gateway_enable_instapay === false` (حتى لو وُجد عنوان قديم في الإعدادات).
  - لا يذكر **الشحن المجاني** عند إيقاف `free_shipping_enabled === false`، ويوضح مصاريف الشحن حسب المحافظة دائماً.
- **ضبط المخاطبة (المذكر/المؤنث):** يلتزم بأسلوب آخر رسالة من العميل أو بصيغة محايدة (`يا فندم` / `حضرتك`) بدون سحب صيغة قديمة من رسائل سابقة.
- **صناديق الاقتباس (Quote Boxes):** تُستخدم فقط في رسائل الـ Nudge (`.` / `؟`) أو عند تقسيم الردود لعدة مواضيع.

---

## 🧪 الاختبارات والتحقق

تغطي [`tests/ai-sales-agent.test.mjs`](../tests/ai-sales-agent.test.mjs) و[`tests/admin-deep-search.test.mjs`](../tests/admin-deep-search.test.mjs):
- حجب بحث الويب عن الأسعار والشحن والضمان والكوبونات.
- كشف رسائل الـ Nudge (`.`/`؟`) وPrompt Injection وحماية خصوصية الأوردرات.
- تطبيع المحافظات المصرية (عربي/إنجليزي/همزات/تاء مربوطة) داخل `server/pricing.ts`.
- فلتر الرسائل الآلية (`isAutomatedSystemBroadcast`) وكشف روابط السلة المزيفة (`hasFakeCartLinkLabel`).
- استعادة النص العربي السليم ومنع تسريب JSON خام عند انقطاع رد الموديل (`parseStructuredReplies` + `looksLikeRawJsonPayload`).
- إخفاء المفاتيح السرية والحفاظ عليها عند الحفظ الجزئي من الأدمن داشبورد.
- البحث العميق عبر صفحات الأدمن مع صلاحيات RBAC.

```bash
# تشغيل اختبارات الإيجنت والبحث العميق + اختبارات الحماية والدفع + بناء الإنتاج
node --test tests/ai-sales-agent.test.mjs tests/admin-deep-search.test.mjs tests/production-hardening.test.mjs tests/realtime-watchdog.test.mjs tests/qamar-parity-and-payments.test.mjs
npm run build
```

---

## 🔐 متغيرات البيئة (بدون أسرار داخل الكود)

يمكن إدخال المفاتيح إما عبر لوحة الإدارة (مخزنة داخل `store_settings.settings.ai_agent_config` ومخفية عن المتصفح) أو عبر متغيرات البيئة:

- `GEMINI_API_KEY` — للمحادثة (Primary) و`gemini-embedding-001` (`768d`).
- `GROQ_API_KEY` — لتفريغ الفويسات (`whisper-large-v3-turbo`) وبديل LLM سريع.
- `REQUESTY_API_KEY` · `OPENROUTER_API_KEY` — مزودات احتياطية.
- `TAVILY_API_KEY` — بحث المواصفات الفنية فقط.
- `LANGSMITH_API_KEY` · `LANGSMITH_ENDPOINT` (مثل `https://aws.api.smith.langchain.com` أو US/EU حسب منطقة مساحة العمل) · `LANGSMITH_PROJECT`.
- `CRON_SECRET` — لحماية مسار تذكير السلات المتروكة (`followup-cron`).
- إعدادات الربط مع WhatsApp Pro CRM (`WHATSAPP_CRM_*`) ومفتاح `webhook_secret` الموقّع بـ HMAC-SHA256.
