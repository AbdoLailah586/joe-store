<div align="center">
  <img src="https://img.shields.io/badge/Language-English_(Default)-0F172A?style=for-the-badge" alt="English" />
  <a href="./CLOUD_WORKFLOWS_AND_WATCHDOG.ar.md">
    <img src="https://img.shields.io/badge/Read_in-Arabic_%D8%A7%D9%84%D8%B9%D8%B1%D8%A8%D9%8A%D8%A9-22C55E?style=for-the-badge" alt="Arabic Version" />
  </a>
  <br />
  <sub><strong>English</strong> · <a href="./CLOUD_WORKFLOWS_AND_WATCHDOG.ar.md">العربية</a></sub>
</div>

---

<p align="center">
  <img src="assets/workflows-header.svg" alt="JOE Store — Antigravity Cloud Session Watchdog & GitHub Workflows" width="100%" />
</p>

<p align="center">
  <a href="../README.md"><img src="https://img.shields.io/badge/%E2%AC%85_Back_to-JOE_Store_README-0F1626?style=for-the-badge&logoColor=FBBF24" alt="Back to README" /></a>
  <img src="https://img.shields.io/badge/Watchdog-Hourly_Cloud_Session-10B981?style=for-the-badge" alt="Hourly Watchdog" />
  <img src="https://img.shields.io/badge/Alerts-WhatsApp_Pro_(AR)-25D366?style=for-the-badge&logo=whatsapp&logoColor=white" alt="WhatsApp Alerts" />
  <img src="https://img.shields.io/badge/GitHub_Actions-4_Workflows-3B82F6?style=for-the-badge&logo=githubactions&logoColor=white" alt="4 GitHub Actions" />
  <img src="https://img.shields.io/badge/Security-Gitleaks_%7C_Semgrep_%7C_Trivy-F59E0B?style=for-the-badge&logoColor=080C14" alt="Security Scans" />
</p>

> **Dedicated guide in [JOE Store](../README.md) documentation** — explains **real-time monitoring, plain-language WhatsApp Pro alerts, the hourly Antigravity Cloud Session that diagnoses bugs and opens auto-healing PRs, and the 4 GitHub Actions workflows**.

---

## How the Protection & Self-Healing Loop Works

```mermaid
%%{init: {'theme':'base','themeVariables':{'primaryColor':'#151F33','primaryTextColor':'#F8FAFC','primaryBorderColor':'#10B981','lineColor':'#F59E0B','secondaryColor':'#0F1626','tertiaryColor':'#062C22','background':'#080C14'}}}%%
flowchart TB
    subgraph LIVE["1 · Real-Time Telemetry"]
        U["👤 Customer Browser\nclientWatchdog.ts\n+ ErrorBoundary"] --> API["/api/store\n(reportClientIncident)"]
        S["⚙️ Server, Paymob,\nSahl RPA & Security"] --> MON["server/monitoring.ts\nrecordOperationalAlert\n(L1 + DB Dedupe)"]
        API --> MON
    end

    MON --> DB[("system_alerts\n(Neon PostgreSQL)")]
    MON --> WA["📲 WhatsApp Pro\nPlain-Language Alerts\nwith Severity Badge"]
    MON -->|"critical + 15m cooldown"| DISP["🚨 watchdog-dispatch.yml\n(Emergency Triage)"]

    subgraph AGY["2 · Antigravity Cloud Session (Hourly)"]
        PROBE["GET /api/store?cron=watchdog-status\n(Bearer CRON_SECRET)"]
        DIAG["Root-Cause Analysis in Repo"]
        FIX["Code Fix + Tests\n+ Push Branch / Auto PR"]
        REPORT["Hourly Health Summary\non WhatsApp"]
        PROBE --> DIAG
        DIAG -->|"Real bug found"| FIX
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

## 1. Hourly **Antigravity Cloud Session** (Watchdog & Auto-Healing)

A scheduled cloud automation session monitors production 24/7 without requiring any local machine to stay online.

### What It Inspects Every Hour
Calls the protected health endpoint:

```http
GET https://www.joestore-eg.com/api/store?cron=watchdog-status
Authorization: Bearer <CRON_SECRET>
```

> `cron=watchdog-status` passes through [`middleware.js`](../middleware.js) only with an `Authorization` header and is validated using `safeTokenMatches` inside [`api/store.ts`](../api/store.ts).

The JSON report includes:
1. **Store & DB health** with live query latency (`dbLatencyMs`).
2. **Open alerts (`openAlerts`)** from `system_alerts` (client errors, slow pages, API errors, security events).
3. **Full Sahl automation health (`sahl`):** order counts by status, stuck/problem orders (>30 min, excluding cancelled), unapplied reverse-sync events, desktop agent heartbeat (`agentId`, `branchId`, `sahlState`, `lastSeenAt`, `lastRunStatus`, `lastRunError`), last 5 hourly audits, failed commands, and negative branch stock.
4. **Security indicators (`security`):** active rate-limit alerts and open data-breach reports.
5. **Background jobs (`backgroundJobs`):** queue status breakdown (`whatsapp_dispatch`, `email_dispatch`, `erp_sync_webhook`).

### What It Does When an Issue Appears
1. Sends a concise, plain-language WhatsApp summary indicating store health, alert count, Sahl status, and whether manual intervention is needed.
2. When a real bug is detected: analyzes the repository, applies a minimal safe fix, runs `tsc` and `node --test`, pushes a `fix/auto-*` branch, opens a Pull Request for CI/Security review, and reports the summary on WhatsApp.

#### Real Examples from `git log`
- `fix(auto): expose Sahl agentHeartbeat and order_status in watchdog-status` (PR #3)
- `fix(auto): extend Sahl reconcile alert dedupe to 6h and use safeTokenMatches for cron=jobs` (PR #2)
- `fix(auto): allow authenticated cron=watchdog-status through edge middleware` (PR #1)
- `fix(watchdog): ignore background-tab/inflated LCP alerts and simplify Arabic wording` (`aa862aa`)
- `fix(security): auto-ensure and reconcile data_breach_reports schema at runtime` (`75a70bf`)

---

## 2. Plain-Language Real-Time Alerts via **WhatsApp Pro**

[`server/monitoring.ts`](../server/monitoring.ts) and [`src/utils/clientWatchdog.ts`](../src/utils/clientWatchdog.ts) translate technical faults into clear, friendly WhatsApp messages with severity badges:

| Source (`source`) | Severity | Meaning |
| :--- | :---: | :--- |
| `api.unhandledError` | `🚨 Critical` | Unexpected server error — hourly watchdog will investigate |
| `legal.dataBreachReport` | `🚨 Critical` | New privacy/security breach report requiring review within 48 hours |
| `sahl.orderSyncFailed` | `🔴 High` | Order failed to register in Sahl — check Sahl or review order |
| `client.react_crash` | `🔴 High` | Client page crashed (caught by `StoreErrorBoundary`) |
| `auth.bruteForceBlocked` | `🔴 Security` | Repeated failed logins blocked and account temporarily locked |
| `security.agentAuthFailed` | `🔴 Security` | Unauthorized request targeting Sahl/print agent rejected |
| `sahl.commandFailed` | `🟡 Minor` | Desktop command failed on the Sahl PC — verify app/PC status |
| `sahl.reconcileIssues` | `🟡 Follow-up` | Delayed active orders in Sahl (6-hour dedupe) |
| `client.js_error` / `client.unhandled_rejection` | `🟡 Minor` | Minor browser JS error |
| `client.slow_page` / `perf.slowApi` | `🟡 Minor` | Transient page slowness (ignores background-tab & inflated LCP noise) |
| `security.csrfBlocked` | `🟡 Security` | Unauthorized cross-origin request rejected |
| `security.botBlocked` | `🟢 Shield` | Scraper/AI bot blocked (routine protection) |

> **Anti-Spam Deduplication:** Two-layer dedupe (L1 memory + `system_alerts` time-window check), `MAX_REPORTS_PER_PAGE = 5`, and a `15-minute` cooldown before re-triggering `watchdog-dispatch.yml`.

---

## 3. The 4 GitHub Actions Workflows

| Workflow | Trigger | Steps & Tooling |
| :--- | :--- | :--- |
| **[`ci.yml`](../.github/workflows/ci.yml)** | `push` / `pull_request` on `main` & `staging` | `npm ci` → `npm audit --omit=dev --audit-level=high` → `npx tsc --noEmit` → `npm test` (38 suites) → `npm run build` |
| **[`security-scan.yml`](../.github/workflows/security-scan.yml)** | `push` / `pull_request` + weekly Mon `04:00 UTC` | • **Gitleaks** (full history secret scan)<br>• **Semgrep Core Gate** → `semgrep-core.sarif` (`javascript`, `typescript`, `react`, `owasp-top-ten`)<br>• **Semgrep Deep Audit** → `semgrep-deep.sarif` (`nodejs`, `python`, `secrets`, `sql-injection`, `xss`)<br>• **Trivy FS Scan** → `trivy-results.sarif` (`vuln`, `misconfig`, `secret`)<br>• **Dependency & Hardening Suite** |
| **[`backup-neon.yml`](../.github/workflows/backup-neon.yml)** | Daily `02:00 UTC` + manual | • Full Neon PostgreSQL backup (SQL + JSON + `manifest.json`) uploaded as ZIP to Google Drive + WhatsApp report<br>• Checks Neon Free Tier quotas; triggers extra backup & alert above `80%`<br>• Drains background jobs via `GET /api/store?cron=jobs` |
| **[`watchdog-dispatch.yml`](../.github/workflows/watchdog-dispatch.yml)** | `workflow_dispatch` (invoked by `triggerInstantAiWorkflow` on `critical` alerts) | Probes `cron=watchdog-status` (or direct DB fallback), summarizes alerts & Sahl state, and dispatches an urgent WhatsApp alert |

---

## 4. Backup, Quota Monitoring & Migration Scripts

| Script / Launcher | Purpose |
| :--- | :--- |
| [`scripts/backup_neon_to_drive.mjs`](../scripts/backup_neon_to_drive.mjs) · `run_backup.bat` | Exports `dump.sql` + `tables/*.json` + `manifest.json` compressed via `fflate` ZIP to Google Drive (excludes bulky `scraped_products`) |
| [`scripts/monitor_neon_limits.mjs`](../scripts/monitor_neon_limits.mjs) · `run_neon_monitor.bat` | Queries Neon API v2 for **Egress (5 GiB)**, **Compute (100 CU-hrs)**, and **Storage**, alerting per 5% bucket above `NEON_ALERT_THRESHOLD_PCT` (`80%`) |
| [`scripts/migrate_neon_db.mjs`](../scripts/migrate_neon_db.mjs) | Full database migration (schema, constraints, indexes, sequences, row-count verification) across Neon accounts |

---

## Required Environment Variables / GitHub Secrets (Names Only)

| Category | Names |
| :--- | :--- |
| **Database & Monitoring** | `DATABASE_URL` · `CRON_SECRET` · `NEON_API_KEY` · `NEON_PROJECT_ID` · `NEON_ALERT_THRESHOLD_PCT` |
| **Google Drive Backups** | `GOOGLE_DRIVE_CREDENTIALS_JSON` · `GOOGLE_DRIVE_TOKEN_JSON` · `GOOGLE_DRIVE_BACKUP_FOLDER` |
| **WhatsApp Pro Alerts** | `WHATSAPP_CRM_URL` · `WHATSAPP_CRM_EMAIL` · `WHATSAPP_CRM_PASSWORD` · `WHATSAPP_CRM_TO` |
| **Emergency Dispatch** | `GITHUB_WATCHDOG_TOKEN` (or `GH_WATCHDOG_TOKEN`) · `GITHUB_WATCHDOG_REPO` · `GITHUB_WATCHDOG_WORKFLOW` · `GITHUB_WATCHDOG_REF` · `WATCHDOG_DISPATCH_COOLDOWN_MS` |

> [!CAUTION]
> **Secrets Safety:** Never store keys, passwords, or tokens in code or documentation. Keep them strictly inside **Vercel Environment Variables**, **GitHub Repository Secrets**, and gitignored local `.env` files.

---

<p align="center">
  <a href="../README.md">🏠 Home</a> ·
  <a href="WHATSAPP_AI_SALES_AGENT.md">🤖 AI Sales Agent</a> ·
  <a href="SAHL_AUTOMATION.md">🖥️ Sahl Automation</a> ·
  <a href="ADMIN_DASHBOARD.md">🧭 Admin Dashboard</a> ·
  <a href="ADVANCED_FEATURES.md">✨ Advanced Features</a>
</p>
