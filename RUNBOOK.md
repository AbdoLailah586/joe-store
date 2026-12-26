<div align="center">
  <img src="https://img.shields.io/badge/Language-English_(Default)-0F172A?style=for-the-badge" alt="English" />
  <a href="./RUNBOOK.ar.md">
    <img src="https://img.shields.io/badge/Read_in-Arabic_%D8%A7%D9%84%D8%B9%D8%B1%D8%A8%D9%8A%D8%A9-22C55E?style=for-the-badge" alt="Arabic Version" />
  </a>
  <br />
  <sub><strong>English</strong> · <a href="./RUNBOOK.ar.md">العربية</a></sub>
</div>

---

# Operations Runbook

**Project:** JOE Store  
**Platform:** Vercel + Neon Lakebase PostgreSQL

---

## 1. Deployment Procedure

1. **Local Verification Before Pushing:**
   ```powershell
   node --test tests/*.test.mjs
   npm run build
   ```
2. **Deploy via GitHub:**
   - Push to `main` (`git push origin main`). Vercel builds and promotes automatically.
3. **Post-Deployment Smoke Test:**
   - Load the live storefront and confirm products and PWA load properly.
   - Verify `/api/health` confirms database connectivity.

---

## 2. Emergency Rollback Procedure

1. **Instant Rollback in Vercel:**
   - Open Vercel Project → **Deployments** → choose the last healthy deployment → **Promote to Production**.
2. **Git Revert:**
   ```powershell
   git revert HEAD
   git push origin main
   ```

---

## 3. Database Backup & Restore

- **Neon Console (PITR):** Supports Point-in-Time Recovery and instant branching before risky migrations.
- **Manual Catalog Backup:**
  ```powershell
  node scripts/manage_catalog.mjs backup
  ```
  Saves timestamped JSON snapshots under `backups/`.

---

## 4. Payment Reconciliation & Order Confirmation

- **Supported Flows:**
  1. Online Card / E-Wallet payments (Paymob / Kashier) or Shipping-Fee Deposit orders verified automatically via HMAC callbacks (see `docs/ADVANCED_FEATURES.md` & `docs/WHATSAPP_AI_SALES_AGENT.md`).
  2. Manual transfer orders (when enabled) remain in `Payment Hold` until verified by an admin.
- **Mismatch Protection:** Orders cannot ship unpaid unless explicitly configured as Cash on Delivery or overridden with a logged admin exception.

---

## 5. Incident Response & Contacts

- **Technical Contact:** Abdolailah
- **Emergency / Support Phone:** `+201554826209`
- **Email:** `abdolailah586@gmail.com`
- **Containment Steps:**
  1. If any secret (`DATABASE_URL`, mail password, API key) is suspected leaked, rotate immediately in Vercel Environment Variables and redeploy.
  2. During abuse or traffic spikes, enable mitigation rules in Vercel Firewall.
