<div align="center">
  <img src="https://img.shields.io/badge/Language-English_(Default)-0F172A?style=for-the-badge" alt="English" />
  <a href="./SAHL_AUTOMATION.ar.md">
    <img src="https://img.shields.io/badge/Read_in-Arabic_%D8%A7%D9%84%D8%B9%D8%B1%D8%A8%D9%8A%D8%A9-22C55E?style=for-the-badge" alt="Arabic Version" />
  </a>
  <br />
  <sub><strong>English</strong> · <a href="./SAHL_AUTOMATION.ar.md">العربية</a></sub>
</div>

---

<p align="center">
  <img src="assets/sahl-header.svg" alt="JOE Store — Sahl Desktop RPA & Sync Studio" width="100%" />
</p>

<p align="center">
  <a href="../README.md"><img src="https://img.shields.io/badge/%E2%AC%85_Back_to-JOE_Store_README-0F1626?style=for-the-badge&logoColor=FBBF24" alt="Back to README" /></a>
  <img src="https://img.shields.io/badge/Workflows-16_Built--in-3B82F6?style=for-the-badge" alt="16 Workflows" />
  <img src="https://img.shields.io/badge/RPA_Tools-28_Actions-F59E0B?style=for-the-badge&logoColor=080C14" alt="28 Tools" />
  <img src="https://img.shields.io/badge/DB_Tables-8_Synced-10B981?style=for-the-badge" alt="8 DB Tables" />
  <img src="https://img.shields.io/badge/Sync-Bidirectional-8B5CF6?style=for-the-badge" alt="Bidirectional" />
</p>

> **Dedicated guide in [JOE Store](../README.md) documentation** — explains the full bidirectional desktop **RPA automation engine for Sahl (`Sahl.exe`)**, syncing live cloud orders, stock, prices, and treasury movements, plus the signed ERP webhook bridge.

---

## System Overview

Instead of double-entering invoices manually, **JOE Store** runs a bidirectional desktop RPA engine (`server/sahlDesktop.js` + `src/pages/admin/SahlSyncStudio.tsx`) bridging:

- **Cloud Store (JOE Store / Neon PostgreSQL)**
- **In-store Windows cashier/laptop running `Sahl.exe`**
- **Multiple branches** (`retail_main` for online/retail and `wholesale` for wholesale inventory)

Complete with **echo-loop suppression**, **customer deduplication**, live **`agent_heartbeat` monitoring**, and hourly automatic reconciliation.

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

## Core Files

| File | Role |
| :--- | :--- |
| [`server/sahlDesktop.js`](../server/sahlDesktop.js) | Backend engine: 28 tools, 16 workflows, 8 DB tables, branch splitting, barcode/customer matching, echo guard, and hourly reconciliation |
| [`src/pages/admin/SahlSyncStudio.tsx`](../src/pages/admin/SahlSyncStudio.tsx) | **Sahl Sync Studio** UI (`?section=sahl`) with 6 tabs and visual step builder |
| [`server/erpSync.js`](../server/erpSync.js) | Signed `HMAC-SHA256` webhook bridge (`x-joe-sync-signature`) with `background_jobs` retries |
| [`api/store.ts`](../api/store.ts) | Protected RPC gateway handling `x-sahl-agent-token` polling, `agent_heartbeat`, and Admin actions |
| [`tests/sahl-desktop-sync.test.mjs`](../tests/sahl-desktop-sync.test.mjs) · [`tests/erp-sync.test.mjs`](../tests/erp-sync.test.mjs) | Automated tests for sync flows, echo suppression, and security |

---

## 6 Tabs Inside `Sahl Sync Studio`

| Tab | ID | Purpose |
| :--- | :---: | :--- |
| **Workflow & Step Builder** | `builder` | Create, edit, reorder, and toggle RPA steps inside any workflow using tool presets and dynamic variables |
| **Orders & Scenario Lab** | `orders` | Track every queued order and run test scenarios (full payment, partial credit, wholesale branch, internal transfer) |
| **Reverse Sync (Sahl → Store)** | `reverse` | Review and apply stock, price, invoice, balance, and treasury events pushed from Sahl without feedback loops |
| **Branches, Barcodes & Aliases** | `branches` | Manage branches (`retail_main`, `wholesale`), factory carton barcode aliases (`sahl_item_aliases`), internal transfers (`sahl_branch_transfers`), and duplicate customer merges |
| **Hourly Auto-Auditor** | `audit` | View `sahl_desktop_audits` history and run manual reconciliation for pending/stuck/failed orders |
| **Security, Treasuries & Connection** | `settings` | Rotate `x-sahl-agent-token`, monitor live heartbeat (Online within 25s), and configure treasuries and timings |

### Supported Dynamic Template Variables

```text
{{orderNumber}}   {{customerName}}   {{customerPhone}}   {{customerAddress}}
{{paymentMethod}} {{paidAmount}}     {{remainingAmount}} {{totalAmount}}
{{targetAccountName}}                {{defaultOnlineCustomer}}               {{notes}}
```

---

## 16 Built-in Workflows (`DEFAULT_SAHL_WORKFLOWS`)

| # | ID | Action | Trigger |
| :-: | :--- | :--- | :--- |
| 1 | `launch_and_login` | Launch `Sahl.exe`, click trial, log in, bring Topmost, and open sales | `manual_or_precheck` |
| 2 | `sale_full_payment` | Full-paid sale under unified online account + customer details in notes + F11/F9/F10 | `order_full_payment` |
| 3 | `sale_partial_credit` | Partial/credit sale creating a real customer account and splitting payment in F11 | `order_partial_or_credit` |
| 4 | `cancel_sales_invoice` | Locate sale invoice by number, verify, and delete to restore stock with echo guard | `order_cancelled` |
| 5 | `sales_return` | Open sales return tab to return specific items without deleting the original invoice | `order_return` |
| 6 | `purchase_invoice` | Open purchase invoice tab to record supplier restocks | `purchase_restock` |
| 7 | `stocktake_count` | Open stocktake tab to push absolute physical counts from the Admin Dashboard | `stocktake` |
| 8 | `create_sahl_item` | Create a new item in Sahl's catalog with duplicate protection | `create_item` |
| 9 | `update_sahl_item` | Sync edited price, name, or active state to Sahl | `update_item` |
| 10 | `delete_sahl_item` | Delete item from Sahl (auto-deactivates if referenced by invoices) | `delete_item` |
| 11 | `reverse_sahl_to_server` | Periodic reverse sync pushing items, invoices, balances, and treasury via Outbox | `schedule_reverse` |
| 12 | `purchase_return` | Return damaged/excess stock to suppliers | `purchase_return` |
| 13 | `stock_adjust` | Record stock shrinkage, damage, gifts, or adjustments | `stock_adjust` |
| 14 | `transfer_out_wholesale` | Internal transfer out from wholesale to retail branch | `transfer_out` |
| 15 | `transfer_in_retail` | Receive internal transfer in retail without overwriting wholesale pricing | `transfer_in` |
| 16 | `hourly_reconcile` | Hourly supervisor recovering missing, stuck, or failed orders | `schedule_hourly` |

---

## 28 Control Tools (`SAHL_TOOL_CATALOG`)

<details>
<summary><strong>Expand all 28 tools by category</strong></summary>

| Category | Tools |
| :--- | :--- |
| **App & Input Protection (6)** | `ensure_sahl_running` · `click_trial_button` · `login_sahl` · `force_focus_sahl` (Topmost) · `lock_user_input` (emergency hotkey `Ctrl+Alt+Esc`) · `unlock_user_input` |
| **Tabs & Accounts (3)** | `open_tab` (11 Sahl tabs) · `ensure_customer` · `ensure_item` |
| **Cancellations & Returns (1)** | `find_and_delete_sale_invoice` |
| **Invoice & Items (4)** | `add_order_items` · `add_single_item` · `set_invoice_account` · `set_invoice_notes` |
| **Payment & Save (4)** | `open_payment_f11` · `apply_payment_split` (`order` / `full_cash` / `full_credit`) · `save_invoice_f9` (no print) · `new_invoice_f10` |
| **Reverse Sync (5)** | `sync_items_from_sahl` · `sync_invoices_from_sahl` · `sync_accounts_from_sahl` · `sync_treasury_from_sahl` · `flush_reverse_outbox` |
| **Utilities (3)** | `click_button_by_text` · `dismiss_popups` · `wait_seconds` |
| **Server & Audit (2)** | `send_server_ack` · `run_reconcile` |

</details>

---

## Key Engineering Highlights

### 1. Multi-Branch Stock Splitting
- **`retail_main`** (`primary_online`): receives online orders and syncs live stock with the storefront.
- **`wholesale`** (`inventory_only`): syncs inventory only and protects wholesale prices from leaking to retail.
- `splitOrderItemsAcrossBranches` automatically splits orders across branches when one branch lacks full stock.
- `autoSettleInTransitTransfers` settles pending internal transfers automatically while skipping internal accounts.

### 2. Linked Echo-Window Suppression (Zero Infinite Loops)
- `computeLinkedEchoWindow(intervalSeconds)` couples the echo-ignore window directly to reverse-sync cadence.
- Every automated invoice, deletion, or stocktake registers its ID so reverse sync skips re-importing it, replaying deferred events cleanly via `replayDeferredReverseEventsForJob`.

### 3. Barcode & Customer Identity Matching
- `isRealManufacturerBarcode` separates real carton/factory barcodes from internal IDs (`prod-`, `sku-`, `joe-`) via `sahl_item_aliases`.
- Internal **GS1-20 EAN-13** barcode generation fills missing factory codes (see [Advanced Features](ADVANCED_FEATURES.md)).
- `normalizeEgyptianPhone` + `normalizeArabicName` + **edit distance ≤ 2** prevents duplicate customer accounts.

### 4. Automatic Catalog Event Queuing
- Create product → queues `create_item` + initial stocktake (`enqueueNewProductsToSahlDesktop`).
- Update product → queues `update_item` (`enqueueProductUpdatesToSahlDesktop`).
- Delete/deactivate product → queues `delete_item` (`enqueueProductDeleteToSahlDesktop`).

---

## 8 Sahl Database Tables

| Table | Purpose |
| :--- | :--- |
| `sahl_desktop_orders` | Outbound invoice, stocktake, and item command queue (`pending` / `claimed` / `done` / `failed`) |
| `sahl_desktop_events` | Inbound reverse-sync events and application status |
| `sahl_desktop_commands` | Immediate manual commands sent to the desktop agent |
| `sahl_desktop_audits` | Hourly reconciliation audit log (`still_pending`, `still_failed`, `requeued_stuck`) |
| `sahl_item_aliases` | Factory/carton barcode mappings per branch |
| `sahl_customer_aliases` | Deduplicated customer mappings between store and Sahl |
| `sahl_branch_items` | Independent per-branch stock and price state |
| `sahl_branch_transfers` | Internal stock transfer ledger between wholesale and retail |

---

## Security & Environment Variables (Names Only)

- **Agent Auth:** `x-sahl-agent-token` (≥ 16 chars), routed through `middleware.js` and verified in `api/store.ts` (rotatable via `regenerateSahlAgentToken`).
- **Watchdog Integration:** Exposed through `cron=watchdog-status` (`agentHeartbeat` + `problemOrders`), see [Cloud Workflows & Watchdog](CLOUD_WORKFLOWS_AND_WATCHDOG.md).
- **Fallback ERP Webhook (`server/erpSync.js`):** Uses `JOE_SAHL_ERP_WEBHOOK_URL` (or `ERP_SYNC_WEBHOOK_URL`) and `SYNC_WEBHOOK_SECRET` (or `JOE_SAHL_SYNC_SECRET`).

---

<p align="center">
  <a href="../README.md">🏠 Home</a> ·
  <a href="WHATSAPP_AI_SALES_AGENT.md">🤖 AI Sales Agent</a> ·
  <a href="ADMIN_DASHBOARD.md">🧭 Admin Dashboard</a> ·
  <a href="CLOUD_WORKFLOWS_AND_WATCHDOG.md">☁️ Cloud Watchdog</a> ·
  <a href="ADVANCED_FEATURES.md">✨ Advanced Features</a>
</p>
