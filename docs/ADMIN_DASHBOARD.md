<div align="center">
  <img src="https://img.shields.io/badge/Language-English_(Default)-0F172A?style=for-the-badge" alt="English" />
  <a href="./ADMIN_DASHBOARD.ar.md">
    <img src="https://img.shields.io/badge/Read_in-Arabic_%D8%A7%D9%84%D8%B9%D8%B1%D8%A8%D9%8A%D8%A9-22C55E?style=for-the-badge" alt="Arabic Version" />
  </a>
  <br />
  <sub><strong>English</strong> · <a href="./ADMIN_DASHBOARD.ar.md">العربية</a></sub>
</div>

---

<p align="center">
  <img src="assets/admin-header.svg" alt="JOE Store — Admin Dashboard & 27-Section RBAC Hub" width="100%" />
</p>

<p align="center">
  <a href="../README.md"><img src="https://img.shields.io/badge/%E2%AC%85_Back_to-JOE_Store_README-0F1626?style=for-the-badge&logoColor=FBBF24" alt="Back to README" /></a>
  <img src="https://img.shields.io/badge/RBAC_Sections-27_Modules-F59E0B?style=for-the-badge&logoColor=080C14" alt="27 Sections" />
  <img src="https://img.shields.io/badge/Sidebar_Groups-5_Categories-3B82F6?style=for-the-badge" alt="5 Groups" />
  <img src="https://img.shields.io/badge/Auth-scrypt_%2B_TOTP_2FA-10B981?style=for-the-badge" alt="scrypt + TOTP" />
  <img src="https://img.shields.io/badge/Shift_UI-Eye--Comfort_Dark-8B5CF6?style=for-the-badge" alt="Eye Comfort Dark" />
</p>

> **Dedicated guide in [JOE Store](../README.md) documentation** — covers the complete Admin ERP/CRM workspace (`AdminShell`, all **27 RBAC-protected sections**, deep global settings search, and every settings/customization card).

---

## Architecture & RBAC Permissions (`lib/access.js`)

The Admin Dashboard is a complete bilingual (AR/EN) ERP/CRM workspace governed by a strict allowlist inside [`lib/access.js`](../lib/access.js):

- **3 Access Tiers:** `customer` · delegated staff with per-section permissions (`admin_permissions` JSONB) · full `admin`.
- **Owner & Self Protection:** The owner account and currently logged-in account cannot be downgraded from the permission editor.
- **Dual Enforcement (Client + Server):** The same policy controls visible tabs in `AdminShell.tsx` and validates every admin request server-side in `api/store.ts` directly against PostgreSQL.
- **Auto-Refreshing Permissions:** Refreshes on window focus, reconnect, and every 60 seconds.
- **Eye-Comfort Mode for Long Shifts:** Admin-only moon/sun toggle (`joe_admin_dark_v1`) gently inverts surfaces while re-inverting images/icons without affecting the public storefront theme.
- **Deep Global Admin Search (`adminSearchIndex.ts`):** Searches tools and **individual nested settings** across all 27 admin pages with Arabic normalization (hamzas, taa marbouta), RBAC filtering, smooth scroll-to-element, and golden highlight flash.

---

## Map of All 27 Sections Across 5 Groups

### 1. Management (2)

| Section | Query `?section=` | Components / Purpose |
| :--- | :--- | :--- |
| **Overview** | `overview` | [`OverviewPanel.tsx`](../src/pages/admin/OverviewPanel.tsx) — Live KPI cards with instant drill-down dialogs |
| **Sales Analytics** | `analytics` | [`AdminTools.tsx`](../src/pages/admin/AdminTools.tsx) — Delivered-sales reports with date-range filters and breakdown cards |

### 2. Catalog & Stock (7)

| Section | Query `?section=` | Components / Purpose |
| :--- | :--- | :--- |
| **Products** | `products` | [`ProductsCatalogManager.tsx`](../src/pages/admin/ProductsCatalogManager.tsx) — Table/grid view, inline quick edit/save, bulk update (price/old price/stock), show/hide/feature/duplicate/delete, verified image upload, and **Amazon-ready ZIP export** (`productExportZip.ts`) |
| **Scraped Web Catalog** | `scraped_catalog` | [`ScrapedCatalogPanel.tsx`](../src/pages/admin/ScrapedCatalogPanel.tsx) — Staging hub to review and approve **14,336 products** scraped from 19 supplier/brand sites (`scraped_products`) without polluting the live catalog; smart matching, image/spec sync, and approve-with-pricing |
| **Inventory & Reports** | `inventory` | [`InventoryTab.tsx`](../src/pages/admin/InventoryTab.tsx) & [`InventoryReportsPanel.tsx`](../src/pages/admin/InventoryReportsPanel.tsx) — Valuation/cost reports and CSV/XLSX exports with formula-injection protection |
| **Data & Image Quality** | `quality` | [`AdminTools.tsx`](../src/pages/admin/AdminTools.tsx) — Flags missing image, price, cost, model, brand, gallery image, or unverified specs |
| **Stocktake & Reconciliation** | `stocktake` | [`AdminTools.tsx`](../src/pages/admin/AdminTools.tsx) — Local draft stocktake, **mobile QR/Barcode/OCR scanner** (`MobileScannerModal.tsx`), GS1-20 barcode generator, CSV export, and direct push of **stocktake orders to Sahl** |
| **Reorder Plan** | `reorder` | [`AdminTools.tsx`](../src/pages/admin/AdminTools.tsx) — Suggested purchase quantities based on `threshold` and `target` stock |
| **Supplier Quotes** | `suppliers` | [`SupplierQuotesPanel.tsx`](../src/pages/admin/SupplierQuotesPanel.tsx) — Record and compare supplier pricing |

### 3. Customers & Comms (9)

| Section | Query `?section=` | Components / Purpose |
| :--- | :--- | :--- |
| **Orders & Sales** | `orders` | Server-paginated order management + [`PaymentAttemptsPanel.tsx`](../src/pages/admin/PaymentAttemptsPanel.tsx) (Paymob attempts, errors, timestamps) + [`ReviewsModerationPanel.tsx`](../src/pages/admin/ReviewsModerationPanel.tsx) |
| **Fulfillment & Shipping** | `fulfillment` | [`FulfillmentPanel.tsx`](../src/pages/admin/FulfillmentPanel.tsx) — Picking lists, scan-to-pack, delivery board, returns/refusals log, and live auto-print station with audio chime (`playPrintChime`) |
| **Support Tickets** | `support` | [`SupportPanel.tsx`](../src/pages/admin/SupportPanel.tsx) — Customer support tickets bound to possession cookies |
| **Customers & Abandoned Carts** | `crm` | [`CustomerCrmTab.tsx`](../src/pages/admin/CustomerCrmTab.tsx) — Customer profiles, abandoned carts, and direct outreach |
| **Guest Visitors** | `guests` | [`GuestVisitorsTab.tsx`](../src/pages/admin/GuestVisitorsTab.tsx) & [`GuestInsightsModal.tsx`](../src/pages/admin/GuestInsightsModal.tsx) — Consent-gated visitor analytics with channel/device/segment filters, viewed pages, cart, orders, and CSV export |
| **Users & Permissions** | `users` | [`UsersTab.tsx`](../src/pages/admin/UsersTab.tsx) — Role management and per-section checkboxes for all 27 modules |
| **Email Templates** | `emails` | [`EmailTemplatesTab.tsx`](../src/pages/admin/EmailTemplatesTab.tsx) — Email templates via Gmail SMTP / Brevo / Resend |
| **WhatsApp Settings** | `whatsapp` | [`WhatsAppCrmAdminSection.tsx`](../src/pages/admin/WhatsAppCrmAdminSection.tsx) — Toggle **8 automated triggers** and customize message templates with dynamic variables |
| **AI Sales Agent** | `ai_agent` | [`AiSalesAgentAdminSection.tsx`](../src/pages/admin/AiSalesAgentAdminSection.tsx) — Full 6-tab control hub for the WhatsApp AI Sales Agent ← see **[AI Sales Agent Guide](WHATSAPP_AI_SALES_AGENT.md)** |

### 4. Store Tools (5)

| Section | Query `?section=` | Components / Purpose |
| :--- | :--- | :--- |
| **Screen Finder** | `screens` | [`ScreenFinder.tsx`](../src/pages/admin/ScreenFinder.tsx) — **56 boxes / 192 phone models** with Egyptian Arabic voice search (`ar-EG`), favorites, shelf locations, DB-persisted custom additions, and CSV export |
| **Cover Finder** | `covers` | [`CoverFinder.tsx`](../src/pages/admin/CoverFinder.tsx) — **113 indexed cover images**, brand/design/review/favorite filters, shared edits in `cover_catalog_overrides`, manual additions, and CSV export |
| **Pricing & Margin Calculator** | `pricing` | [`AdminTools.tsx`](../src/pages/admin/AdminTools.tsx) — Suggested selling price calculator from cost, fees, commission, and target margin |
| **Price Tags & Labels** | `labels` | [`AdminTools.tsx`](../src/pages/admin/AdminTools.tsx) — 3 printable templates: A4 price cards, A4 EAN-13 barcode grids, and `50×25mm` thermal labels |
| **Tools Hub** | `tools` | [`AdminTools.tsx`](../src/pages/admin/AdminTools.tsx) — Quick directory of all store tools the current user can access |

### 5. Settings & Advanced Systems (4)

| Section | Query `?section=` | Components / Purpose |
| :--- | :--- | :--- |
| **Loyalty Points & Rewards** | `points` | [`PointsPanel.tsx`](../src/pages/admin/PointsPanel.tsx) — Welcome bonus, points per 100 EGP, review bonus, expiry, point value, and redemption caps |
| **Sahl Live Sync (RPA)** | `sahl` | [`SahlSyncStudio.tsx`](../src/pages/admin/SahlSyncStudio.tsx) — Complete Sahl automation studio ← see **[Sahl Automation Guide](SAHL_AUTOMATION.md)** |
| **Security & Audit Log** | `security` | [`SecurityPanel.tsx`](../src/pages/admin/SecurityPanel.tsx) — **TOTP 2FA** setup/verify/disable, sign out all devices, **Audit Log**, live `system_alerts`, and **48-hour Data Breach Reports** (`data_breach_reports`) |
| **Appearance & Store Settings** | `settings` | Houses every detailed settings card listed below ⬇️ |

---

## Settings & Customization Cards

| Card | File | Key Controls |
| :--- | :--- | :--- |
| **Theme Studio** | [`ThemeStudioCard.tsx`](../src/pages/admin/ThemeStudioCard.tsx) | Switch between **4 official themes** (`royal_gold`, `monochrome_noir`, `vanilla_espresso`, `vanilla_espresso_gold`) + live `?theme=<id>` preview + Light/Dark |
| **Printer & Invoice Settings** | [`PrintSettingsCard.tsx`](../src/pages/admin/PrintSettingsCard.tsx) | Sizes `100×150` / `80mm` / `72mm` / `58mm` / `A4` / `custom`, mode (`combined` / `waybill` / `invoice`), copies, tax QR, logo/prices/SKU toggles, and print-station token generator |
| **Deposit & COD Settings** | [`DepositSettingsCard.tsx`](../src/pages/admin/DepositSettingsCard.tsx) | Mode (`fixed` / `percentage` / `shipping_fee`), minimum amount, live Mansoura/Cairo preview, and `allow_cod` toggle |
| **Payment Gateway Settings** | [`PaymentGatewaySettingsCard.tsx`](../src/pages/admin/PaymentGatewaySettingsCard.tsx) | Provider (`paymob` / `kashier`), mode (`test` / `live`), card/wallet/InstaPay integration toggles, test/live key sanity & HMAC verification |
| **Marketing & Ad Tools** | [`MarketingAdToolsCard.tsx`](../src/pages/admin/MarketingAdToolsCard.tsx) | **Meta Pixel ID**, **Google Analytics 4**, **Google Search Console**, and live feed links `/meta-feed.csv` · `/meta-feed.xml` · `/sitemap.xml` |
| **Automated WhatsApp Settings** | [`WhatsAppCrmAdminSection.tsx`](../src/pages/admin/WhatsAppCrmAdminSection.tsx) | 8 independent triggers: `admin_new_order` · `order_confirmed` · `payment_verified` · `processing` · `shipped` · `out_for_delivery` · `delivered` · `cancelled` + custom templates |
| **Category Manager** | [`CategoryManagerCard.tsx`](../src/pages/admin/CategoryManagerCard.tsx) | Create, edit, and reorder store categories |
| **Customer Service Settings** | [`CustomerServiceSettingsCard.tsx`](../src/pages/admin/CustomerServiceSettingsCard.tsx) | Contact details, store hours, and out-of-stock WhatsApp inquiry policy |
| **Policy Pages Editor** | [`PolicyPagesEditorCard.tsx`](../src/pages/admin/PolicyPagesEditorCard.tsx) | Edit Terms, Privacy, Returns/Exchanges, and Shipping policy pages |

---

## Daily Operations Extras

- **Zero-Cache Admin Reads:** Dashboard, product, and order reads route through `POST /api/store` with `Cache-Control: no-store` so private fields (`cost_price`), hidden items, and immediate edits always reflect live DB state.
- **Unified Drill-Down Dialogs:** Clicking any KPI number, product, or order opens full context inside `DetailsDialog` with direct action links.
- **Bulk Excel Import:** [`ExcelImportModal.tsx`](../src/components/ExcelImportModal.tsx) powered by `read-excel-file` with batched SQL updates (`jsonb_to_recordset`).

---

<p align="center">
  <a href="../README.md">🏠 Home</a> ·
  <a href="WHATSAPP_AI_SALES_AGENT.md">🤖 AI Sales Agent</a> ·
  <a href="SAHL_AUTOMATION.md">🖥️ Sahl Automation</a> ·
  <a href="CLOUD_WORKFLOWS_AND_WATCHDOG.md">☁️ Cloud Watchdog</a> ·
  <a href="ADVANCED_FEATURES.md">✨ Advanced Features</a>
</p>
