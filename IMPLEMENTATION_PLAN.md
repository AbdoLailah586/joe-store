<div align="center">
  <img src="https://img.shields.io/badge/Language-English_(Default)-0F172A?style=for-the-badge" alt="English" />
  <a href="./IMPLEMENTATION_PLAN.ar.md">
    <img src="https://img.shields.io/badge/Read_in-Arabic_%D8%A7%D9%84%D8%B9%D8%B1%D8%A8%D9%8A%D8%A9-22C55E?style=for-the-badge" alt="Arabic Version" />
  </a>
  <br />
  <sub><strong>English</strong> · <a href="./IMPLEMENTATION_PLAN.ar.md">العربية</a></sub>
</div>

---

# Implementation Plan — Production Readiness

**Project:** JOE Store  
**Status:** Approved & executed for launch phase

---

## Phase 1: Security & Headers Hardening (`P0` — Completed)
- Add global edge security headers in `vercel.json` (`HSTS`, `X-Content-Type-Options`, `X-Frame-Options`, `Referrer-Policy`, `Permissions-Policy`).
- Restrict `/api/health` diagnostics and SMTP checks to authenticated admins.
- Clean up CORS headers on auth endpoints and enforce `sameOrigin`.
- **Acceptance:** Responses carry security headers without breaking PWA assets; `/api/health` leaks no DB or password metadata.
- **Rollback:** Revert `vercel.json` and `api/health.js` via Git.

---

## Phase 2: Technical SEO & Structured Data (`P1` — Completed)
- Add `public/robots.txt` blocking `/admin`, `/profile`, and `/api/`.
- Add `public/sitemap.xml` covering public routes.
- Exclude `robots.txt` and `sitemap.xml` from SPA rewrites in `vercel.json`.
- Add Open Graph, Twitter Cards, and Schema.org JSON-LD metadata in `index.html`.
- **Acceptance:** `/robots.txt` and `/sitemap.xml` return HTTP 200 raw files; social previews render Mansoura store branding cleanly.

---

## Phase 3: Testing & Build Verification (`P1` — Completed)
- Run `node --test tests/*.test.mjs` (**102/102 passed** at phase completion).
- Run `npm run build` and verify PWA service worker compilation.

---

## Phase 4: Catalog Transition to Real Inventory (Next Action)
- Provide safe backup/purge script (`scripts/manage_catalog.mjs`).
- Provide intake directory (`catalog_intake/incoming/`).
- Provide AI enrichment and ingestion script (`scripts/ingest_real_product.mjs`).
- Document workflow in [`CATALOG_REAL_PRODUCTS_GUIDE.md`](CATALOG_REAL_PRODUCTS_GUIDE.md).
- **Acceptance:** One-click backups, safe mock purge without touching users/orders/settings, and high-res real product ingestion.
