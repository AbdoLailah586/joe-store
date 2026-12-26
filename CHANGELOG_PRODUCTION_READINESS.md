<div align="center">
  <img src="https://img.shields.io/badge/Language-English_(Default)-0F172A?style=for-the-badge" alt="English" />
  <a href="./CHANGELOG_PRODUCTION_READINESS.ar.md">
    <img src="https://img.shields.io/badge/Read_in-Arabic_%D8%A7%D9%84%D8%B9%D8%B1%D8%A8%D9%8A%D8%A9-22C55E?style=for-the-badge" alt="Arabic Version" />
  </a>
  <br />
  <sub><strong>English</strong> · <a href="./CHANGELOG_PRODUCTION_READINESS.ar.md">العربية</a></sub>
</div>

---

# Changelog: Production Readiness

**Project:** JOE Store  
**Date:** November 2026

---

## 1. Modified Systems & Files

### 1.1 `vercel.json`
- Added global edge security headers across `/(.*)`:
  - `X-Content-Type-Options: nosniff` (MIME-sniffing protection)
  - `X-Frame-Options: SAMEORIGIN` (clickjacking protection)
  - `Referrer-Policy: strict-origin-when-cross-origin`
  - `Permissions-Policy: camera=(), microphone=(), geolocation=()`
  - `Strict-Transport-Security: max-age=63072000; includeSubDomains; preload`
- Excluded `robots.txt` and `sitemap.xml` from SPA fallback rewrites so search engines receive raw static files.

### 1.2 `api/health.js`
- Hidden internal database name (`current_database`), password-length details, and `?test_smtp=1` probing from anonymous callers.
- Restricted verbose diagnostics strictly to authenticated admins (`isAdmin`).
- Public response returns minimal status JSON: `{ "status": "ok", "database": "connected", "timestamp": "..." }`.

### 1.3 `api/send-otp.js` & `api/verify-otp.js`
- Removed redundant `Access-Control-Allow-Origin: *` header to align with strict `sameOrigin` enforcement.

### 1.4 `public/robots.txt`
- Allows indexing of public storefront/catalog pages while blocking `/admin`, `/profile`, and `/api/`.

### 1.5 `public/sitemap.xml`
- Standard XML sitemap covering core public routes with priorities and update frequencies.

### 1.6 `index.html`
- Added canonical link (`<link rel="canonical" ... />`), Open Graph tags, Twitter Cards, and Schema.org `ElectronicsStore` JSON-LD metadata for Mansoura.

---

## 2. Tests & Build Status (at Release Time)

- **Test Suite:** `node --test tests/*.test.mjs` — **102 passed, 0 failed**.
- **Production Build:** `npm run build` succeeded cleanly including PWA generation.
