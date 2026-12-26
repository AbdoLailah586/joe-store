<div align="center">
  <img src="https://img.shields.io/badge/Language-English_(Default)-0F172A?style=for-the-badge" alt="English" />
  <a href="./CATALOG_REAL_PRODUCTS_GUIDE.ar.md">
    <img src="https://img.shields.io/badge/Read_in-Arabic_%D8%A7%D9%84%D8%B9%D8%B1%D8%A8%D9%8A%D8%A9-22C55E?style=for-the-badge" alt="Arabic Version" />
  </a>
  <br />
  <sub><strong>English</strong> · <a href="./CATALOG_REAL_PRODUCTS_GUIDE.ar.md">العربية</a></sub>
</div>

---

# JOE Store Real Products Ingestion Guide (AI-Assisted)

Step-by-step guide to safely clear placeholder/mock products and ingest real in-store inventory using mobile photos and AI enrichment.

---

## Part 1: Clearing Placeholder Data (Mock Data Purge)

Use the safety script `scripts/manage_catalog.mjs` against Neon PostgreSQL:

### 1. Inspect Current Product Counts
```powershell
node scripts/manage_catalog.mjs status
```
Displays total counts grouped by category.

### 2. Create a Local JSON Backup Before Deleting
Backups save automatically inside `backups/` before destructive runs, and can be invoked manually anytime:
```powershell
node scripts/manage_catalog.mjs backup
```

### 3. Purge Options
- **Option A — Delete only the 2,233 Excel-imported rows:**
  ```powershell
  node scripts/manage_catalog.mjs purge-mock
  ```
- **Option B — Wipe the entire products table (100% clean slate):**
  ```powershell
  node scripts/manage_catalog.mjs purge-all --confirm
  ```
  *(Deletes products only — users, admin accounts, orders, and store settings stay 100% intact.)*

---

## Part 2: Photographing & Ingesting Real Products with AI

Instead of typing specs manually, snap photos of real boxes/devices and let AI handle:
1. **Product Identification:** Read exact brand and model numbers (e.g., Joyroom, Anker, Oraimo, Apple, Samsung, Spigen).
2. **Spec Enrichment:** Pull full Arabic & English technical specs (wattage, battery, Bluetooth version, dimensions, compatibility).
3. **High-Res Studio Images:** Locate official unboxed, in-box, and multi-angle images.
4. **Live Database Insert:** Publish directly to Neon PostgreSQL so the item appears immediately in the live store.

---

## Practical Workflow

### Step 1: Take Clear Store Photos
- Capture the front of the box or product clearly showing brand and model (e.g., `JR-T03S Pro`, `A2633`, `A3119`).
- Capture any barcode or spec table on the back of the box.

### Step 2: Submit Photos
- **Direct Chat:** Upload the photo in chat with price and stock quantity.
- **Batch Folder:** Drop images into `joe-store/catalog_intake/incoming/` and request batch processing.

### Step 3: Automated Processing & Confirmation
1. Extract `brand`, `name_ar`, `name_en`, `category`, detailed `specs`, and studio imagery.
2. Confirm retail price, wholesale price, and stock count.
3. Run the ingestion script:
   ```powershell
   node scripts/ingest_real_product.mjs catalog_intake/staging/product_name.json
   ```

---

## Intake Folder Structure
- `catalog_intake/incoming/` — Raw store photos awaiting processing.
- `catalog_intake/staging/` — Enriched JSON payloads awaiting approval.
- `catalog_intake/processed/` — Archived photos after successful ingestion.
- `public/product-images/` — Local optimized image store served rapidly by the CDN.
