<div align="center">
  <img src="https://img.shields.io/badge/Language-English_(Default)-0F172A?style=for-the-badge" alt="English" />
  <a href="./WHATSAPP_AI_SALES_AGENT.ar.md">
    <img src="https://img.shields.io/badge/Read_in-Arabic_%D8%A7%D9%84%D8%B9%D8%B1%D8%A8%D9%8A%D8%A9-22C55E?style=for-the-badge" alt="Arabic Version" />
  </a>
  <br />
  <sub><strong>English</strong> · <a href="./WHATSAPP_AI_SALES_AGENT.ar.md">العربية</a></sub>
</div>

---

# 🤖 WhatsApp AI Sales Agent

> A **production-ready AI Sales Director** connected directly to **JOE Store (Neon PostgreSQL + pgvector)** and **WhatsApp Pro CRM (Baileys)**, managed completely inside the Admin Dashboard (`AiSalesAgentAdminSection`) with real-time observability for every message, tool call, token, and cost in **LangSmith**.

---

## 📌 Core Capabilities Overview

- **Egyptian Arabic Sales Director Persona:** Grounded in established sales methodologies (**SPIN Selling** · **Never Split the Difference** · **LAER** · **Influence** · **The Challenger Sale** · **Gap Selling** · **Strategic Silence**) through **18 RAG sales playbooks**.
- **100% Live Database & Policy Sync:**
  - Prices, stock counts, warranty details, and shipping rates across **27 Egyptian governorates** are read live from PostgreSQL (guessing or sourcing prices/shipping/warranty from the web is strictly blocked).
  - Store policies (`store_policies`: free shipping toggle, enabled Checkout payment methods, deposit rules, store hours) are computed dynamically from live `settings` on **every single turn** — toggling any setting in the Admin Dashboard applies immediately on the next WhatsApp message with zero stale RAG lag.
- **Deal Closing via Pre-Filled Cart Links (`/cart?c=TOKEN`):** Collects confirmed product IDs, quantities, colors/storage, and saves a server-backed link in `ai_agent_cart_links`. The server recomputes live prices, stock caps, shipping, and coupons upon opening (never trusting client-supplied prices).
- **Web Search for Technical Specs Only (Tavily):** Used strictly for specs missing from the database (e.g., waterproof ratings, battery capacity), gated by `isWebSearchQueryAllowed` to block queries about prices, shipping, warranty, stock, payments, or coupons.
- **Full Multimodal Support:**
  - **Voice Notes:** Transcribed in Egyptian Arabic via **Groq Whisper (`whisper-large-v3-turbo`)**.
  - **Product Photos & Payment Receipts:** Analyzed via Vision failover (`product_photo` matches catalog items; `payment_receipt` deterministically escalates to human review without ever auto-confirming payment).
  - **WhatsApp Location Pins:** Extracts the governorate from address text or GPS coordinates for instant shipping lookup.
  - **Quoted Nudges (`.` / `؟`) & Debouncing:** Preserves `replyToMessageId` context and batches rapid consecutive messages via atomic SQL debouncing (`2s`) with zero Redis dependency.
- **Restock Alerts (Out-of-Stock Requests):** Logs missing items in `ai_agent_stock_requests`, sends a real WhatsApp alert to the store owner (1-hour dedupe), and strictly forbids inventing restock ETAs.
- **Multi-Layer Security & Privacy Guardrails:**
  - Blocks any customer from probing another customer's order or phone number (`detectOtherCustomerOrderProbe` + strictly scoping `get_customer_context_and_orders` to the verified sender phone).
  - Detects Arabic and English prompt-injection attempts.
  - Prevents leaking truncated raw JSON to WhatsApp (`looksLikeRawJsonPayload` + clean text recovery in `parseStructuredReplies`).
  - Rejects `/product/` URLs mislabeled as cart links (`hasFakeCartLinkLabel`).
  - Prevents automated system/watchdog/order alerts from falsely pausing the bot for 30 minutes (`autoReplied: true` + `isAutomatedSystemBroadcast`).
  - Dual-channel abandoned-cart reminders: WhatsApp for customers with a verified phone number, and opt-in Browser Notifications for anonymous shoppers.

---

## 🏗️ Architecture & Message Flow

```mermaid
flowchart LR
    WA["WhatsApp Customer"] --> CRM["WhatsApp Pro CRM (Baileys)"]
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

### Server Modules (`server/aiAgent/` — 9 files)

| File | Responsibility |
| :--- | :--- |
| [`server/aiAgent/config.ts`](../server/aiAgent/config.ts) | Config types, `DEFAULT_SYSTEM_PROMPT`, `resolveActiveLlmTargets`, secret masking & blank-save preservation (`openrouter_temperature: 0.15`, `openrouter_max_tokens: 4096`) |
| [`server/aiAgent/schema.ts`](../server/aiAgent/schema.ts) | Idempotent schema creation (`ensureAiAgentSchema`) and Admin analytics (`getAiAgentAnalytics`) |
| [`server/aiAgent/engine.ts`](../server/aiAgent/engine.ts) | 5-round tool loop, smart failover (`429` + `60s` `503/529` model cooldown), greeting fast-path, `parseStructuredReplies` + truncated JSON shield, and `cart_rescue_after_llm_error` |
| [`server/aiAgent/rag.ts`](../server/aiAgent/rag.ts) | Hybrid RAG (`pgvector` `768d` + `pg_trgm`), live `JOIN products`, dynamic `store_policies` generation from `settings`, and `syncSingleProductToRag` on catalog updates |
| [`server/aiAgent/tools.ts`](../server/aiAgent/tools.ts) | The **10 live tools** (`search_products`, `get_product_details`, `find_alternatives_and_complements`, `get_shipping_info`, `get_store_policies_and_payment`, `get_customer_context_and_orders`, `create_cart_link`, `record_stock_request`, `request_human_handoff`, `web_search_product_specs`) |
| [`server/aiAgent/guardrails.ts`](../server/aiAgent/guardrails.ts) | Prompt-injection detection, web-search gating, order privacy probes, forbidden restock ETA checks, `hasFakeCartLinkLabel`, `isAutomatedSystemBroadcast`, and `verifyGroundedPrices` |
| [`server/aiAgent/media.ts`](../server/aiAgent/media.ts) | Voice STT (Groq Whisper), image/receipt OCR (Vision failover), and GPS/address Egyptian governorate resolution |
| [`server/aiAgent/langsmith.ts`](../server/aiAgent/langsmith.ts) | Zero-dependency REST batch tracer (`POST /runs/batch`), US/EU/AWS regional endpoints, real UUID trace URLs, full `messages`, `tool_calls`, and `usage_metadata` logging |
| [`server/aiAgent/salesPlaybookSeed.ts`](../server/aiAgent/salesPlaybookSeed.ts) | 18 concise sales-psychology playbooks distilled from classic sales & negotiation literature |

---

## 🗄️ Database Schema (Migrations)

Two idempotent SQL migrations live in [`migrations/`](../migrations/):

1. [`20261226_ai_sales_agent.sql`](../migrations/20261226_ai_sales_agent.sql):
   - `ai_agent_conversations` (stage, debounce lock token, preferred governorate, pause state)
   - `ai_agent_messages` (full history, media type, quoted message & transcription metadata)
   - `ai_agent_runs` (execution logs, `fallback_attempts`, `tools_called`, `guardrail_flags`, tokens, cost, `latency_ms`, LangSmith trace URL)
   - `ai_agent_cart_links` (server-backed cart tokens storing only `product_id/quantity/color/storage` — never prices)
   - `ai_agent_stock_requests` (out-of-stock customer requests)
   - `ai_agent_cart_reminders` (dedupe table for abandoned-cart follow-ups)
2. [`20261226_ai_rag_system.sql`](../migrations/20261226_ai_rag_system.sql):
   - Enables `vector` and `pg_trgm` extensions
   - Creates `ai_rag_chunks` with `vector(768)` embeddings (`gemini-embedding-001`), HNSW cosine index (`vector_cosine_ops`), GIN trigram indexes (`gin_trgm_ops`), and SHA-256 `content_hash` for incremental updates.

---

## 🔌 Consolidated API Endpoint (`api/whatsapp-ai.ts`)

To stay safely under Vercel Hobby's **12 Serverless Function** limit (`9` files in `api/` + `middleware.js` = `10`), all agent routes are consolidated inside [`api/whatsapp-ai.ts`](../api/whatsapp-ai.ts) and exempted from edge `botShield`:

| Scope | Route (`?action=...`) | Protection |
| :--- | :--- | :--- |
| Public (Storefront) | `GET ?action=resolve-cart&token=...` | Token validation + live server-side repricing |
| Webhook | `POST ?action=webhook` | HMAC-SHA256 `X-WAPro-Signature` (`timingSafeEqual`) |
| Cron | `POST/GET ?action=followup-cron` | `Authorization: Bearer <CRON_SECRET>` (`timingSafeEqual`) |
| Admin (6 tabs) | `getConfig`, `saveConfig`, `syncWebhookToCrm`, `testConnections`, `listConversations`, `getConversation`, `toggleConversationPause`, `sendManualReply`, `listRuns`, `getAnalytics`, `listStockRequests`, `updateStockRequestStatus`, `getRagOverview`, `syncRag`, `upsertRagCustom`, `deleteRagCustom`, `simulateChat` | Session + `ai_agent` RBAC permission + `sameOrigin` |

---

## 🎛️ Admin Dashboard Controls (`AiSalesAgentAdminSection`)

Registered as an RBAC-protected section (`ai_agent`, **27 sections total**) via [`src/pages/admin/AiSalesAgentAdminSection.tsx`](../src/pages/admin/AiSalesAgentAdminSection.tsx) with 6 tabs:

1. **Overview (`overview`)** — Live KPIs, per-service & per-provider connection checks, and CRM webhook sync.
2. **Settings (`settings`)** — Mode (`live_all` / `sandbox_whitelist` / `keyword_trigger`), debounce (`2s`), human-pause window (`30m`), **multi-provider priority LLM pool** (up to 30 masked entries: Gemini / Groq / Requesty / OpenRouter / Custom), LangSmith, Tavily, Sales Director prompt, and `allowed_coupon_codes` (**empty by default** until explicitly permitted).
3. **RAG & Playbooks (`rag`)** — Embedding stats per collection, incremental sync trigger, and custom store-knowledge CRUD.
4. **Live Inbox (`inbox`)** — Stage-filtered conversations, manual replies (auto-pauses bot), pause/resume toggle, and open stock-requests queue.
5. **Simulator (`simulator`)** — Live dry-run sandbox displaying retrieved RAG hits, tool calls, guardrail flags, token usage, latency, and direct LangSmith trace URL.
6. **Logs & Stock Requests (`logs`)** — Full `ai_agent_runs` table with failover attempts, estimated cost, and trace links.

The Admin Dashboard also includes a deep global search index ([`src/pages/admin/adminSearchIndex.ts`](../src/pages/admin/adminSearchIndex.ts)) that searches individual settings across all 27 admin pages with Arabic normalization, RBAC filtering, smooth scroll-to-element, and visual highlight flash (e.g., jumping straight to the free-shipping toggle).

---

## ⚙️ Current Priority & Operational Defaults

- **Model Priority Order:** `gemini-3-flash-preview` (Primary — fast, crisp Egyptian Arabic at `temperature: 0.15` & `max_tokens: 4096`) → `gemini-3.5-flash-lite` → `gemini-3.8-flash` (with `60s` model-level cooldown on `503/529`) → **Groq** → **Requesty** → **OpenRouter**.
- **Checkout-Synced Payment & Shipping Rules:**
  - Full cash on delivery without a shipping-fee deposit is **not** offered when `deposit.allowCod === false`.
  - **InstaPay** is **not** offered when `payment_gateway_enable_instapay === false` (legacy leftover addresses are ignored).
  - **Free shipping** is never promised when `free_shipping_enabled === false`; governorate shipping fees are always stated clearly.
- **Grammatical Gender Tracking:** Follows the customer's **latest** message only, otherwise stays neutral (`يا فندم` / `حضرتك`).
- **Quote Boxes:** Attached only on actual nudges (`.` / `؟`) or multi-bubble splits.

---

## 🧪 Testing & Verification

[`tests/ai-sales-agent.test.mjs`](../tests/ai-sales-agent.test.mjs) and [`tests/admin-deep-search.test.mjs`](../tests/admin-deep-search.test.mjs) verify:
- Web-search blocking for prices, shipping, warranty, stock, and coupons.
- Nudge (`.`/`؟`), prompt-injection, and order-privacy detection.
- Egyptian governorate normalization (hamzas, taa marbouta, `al-` prefix, English aliases) in `server/pricing.ts`.
- Automated broadcast filtering (`isAutomatedSystemBroadcast`) and fake cart-link detection (`hasFakeCartLinkLabel`).
- Clean Arabic text recovery and raw-brace suppression for truncated JSON outputs (`parseStructuredReplies` + `looksLikeRawJsonPayload`).
- Secret masking & blank-save preservation for admin config updates.
- Deep global Admin search with RBAC filtering.

```bash
node --test tests/ai-sales-agent.test.mjs tests/admin-deep-search.test.mjs tests/production-hardening.test.mjs tests/realtime-watchdog.test.mjs tests/qamar-parity-and-payments.test.mjs
npm run build
```

---

## 🔐 Environment Variables (Zero Secrets in Git)

Keys can be saved in the Admin Dashboard (stored in `store_settings.settings.ai_agent_config` and masked in responses) or set via environment variables:

- `GEMINI_API_KEY` — Primary chat LLM & `gemini-embedding-001` (`768d`).
- `GROQ_API_KEY` — Whisper STT (`whisper-large-v3-turbo`) & fast backup LLM.
- `REQUESTY_API_KEY` · `OPENROUTER_API_KEY` — Backup LLM providers.
- `TAVILY_API_KEY` — Technical specs search only.
- `LANGSMITH_API_KEY` · `LANGSMITH_ENDPOINT` (e.g., `https://aws.api.smith.langchain.com`, US, or EU matching your workspace) · `LANGSMITH_PROJECT`.
- `CRON_SECRET` — Secures `followup-cron`.
- WhatsApp Pro CRM connection settings (`WHATSAPP_CRM_*`) and HMAC-SHA256 `webhook_secret`.
