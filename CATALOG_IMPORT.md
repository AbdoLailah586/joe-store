<div align="center">
  <img src="https://img.shields.io/badge/Language-English_(Default)-0F172A?style=for-the-badge" alt="English" />
  <a href="./CATALOG_IMPORT.ar.md">
    <img src="https://img.shields.io/badge/Read_in-Arabic_%D8%A7%D9%84%D8%B9%D8%B1%D8%A8%D9%8A%D8%A9-22C55E?style=for-the-badge" alt="Arabic Version" />
  </a>
  <br />
  <sub><strong>English</strong> · <a href="./CATALOG_IMPORT.ar.md">العربية</a></sub>
</div>

---

# JOE Store Catalog Import Pipeline

2,233 catalog rows were mapped to the original Excel POS codes while preserving retail prices, wholesale prices, and stock counts. The 32 rows with exact model identifiers link to verified official sources and images; the remaining items carry estimated descriptions/specs and illustrative images flagged for review. The Excel sheet contains 308 zero-priced rows and 2 negative-stock rows — prices are never invented, and unavailable items are blocked from checkout.

Inside the Admin Dashboard, open **Inventory & Visibility → Product Data Review Report** to filter estimated data or unpriced items and export reports. Editing a product persists updated names, images, descriptions, highlights, specs, and review status directly to PostgreSQL.

Research sources live in `src/data/catalogEnrichment/`, the prepared catalog lives in `src/data/allExcelProducts.json`, and cached images live in `public/product-images/` (named after source URL hashes to avoid external hotlink failures).

Run the following commands from the repository root to rebuild the prepared dataset (the first command writes an intermediate file and does **not** alter PostgreSQL):

```powershell
node scripts/prepare_excel_catalog.cjs --output .catalog-prepared.json --image-pools src/data/catalogEnrichment/official-image-pools.json --research src/data/catalogEnrichment/verified-overlays.json --brand-profiles src/data/catalogEnrichment/brand-profiles.json --report src/data/catalogEnrichment/import-report.json
node scripts/cache_catalog_images.mjs --input .catalog-prepared.json --pool src/data/catalogEnrichment/official-image-pools.json --output src/data/allExcelProducts.json --report src/data/catalogEnrichment/image-cache-report.json
node scripts/check_excel_catalog.cjs
node --test tests/*.test.mjs
npm run build
node scripts/import_prepared_catalog.mjs --input src/data/allExcelProducts.json
```

The final command runs a **dry-run preview** against a temporary table without modifying production data. Adding `--apply` performs an atomic update strictly on `prod-pos-*` rows while leaving other products untouched. Re-applying overwrites imported fields with the prepared snapshot, so review admin edits first. No schema migration is required.
