import fs from 'node:fs';
import path from 'node:path';
import { neon } from '@neondatabase/serverless';

process.loadEnvFile('.env');
const rawUrl = process.env.DATABASE_URL || process.env.VITE_DATABASE_URL || '';
if (!rawUrl) {
  console.error('❌ Missing DATABASE_URL');
  process.exit(1);
}
const sql = neon(rawUrl);

const IN_PATH = path.resolve('data/scraped_catalog/_direct_part_a.json');

async function main() {
  if (!fs.existsSync(IN_PATH)) {
    console.error('❌ Missing _direct_part_a.json');
    process.exit(1);
  }
  const { products, failed } = JSON.parse(fs.readFileSync(IN_PATH, 'utf8'));
  if (!Array.isArray(products) || !products.length) {
    console.error('❌ No direct products found.');
    process.exit(1);
  }

  const today = new Date().toISOString().split('T')[0];
  let inserted = 0;

  for (const p of products) {
    const productId = String(p.id).slice(0, 100);
    const nameAr = String(p.name_ar || p.name_en || productId).slice(0, 350);
    const nameEn = String(p.name_en || p.name_ar || productId).slice(0, 350);
    const price = Math.max(0, Number(p.price || 0));
    const oldPrice = p.original_price && Number(p.original_price) > price ? Number(p.original_price) : null;
    const stockQty = Math.max(0, Number(p.stock ?? 5));
    const isActive = Boolean(p.is_active) && price > 0;
    const images = Array.isArray(p.images) ? p.images.slice(0, 60) : [];
    const features = Array.isArray(p.features) ? p.features.slice(0, 30) : [];
    const publicSpecs = p.specs && typeof p.specs === 'object' ? { ...p.specs } : {};

    const productDataBlob = {
      id: productId,
      sku: String(p.sku || productId.toUpperCase()).slice(0, 120),
      name_ar: nameAr,
      name_en: nameEn,
      category: String(p.category || 'accessories'),
      brand: String(p.brand || 'Generic'),
      condition: String(p.condition || 'brand_new'),
      price,
      original_price: oldPrice,
      discount_percentage: oldPrice && price > 0 ? Math.round(((oldPrice - price) / oldPrice) * 100) : 0,
      stock: stockQty,
      in_stock: isActive && stockQty > 0 && price > 0,
      is_active: isActive,
      is_featured: false,
      description_ar: String(p.description_ar || nameAr).slice(0, 8000),
      description_en: String(p.description_en || nameEn).slice(0, 8000),
      specs: publicSpecs,
      quick_specs: publicSpecs,
      about_item: features,
      warranty_months: 12,
      rating: 0,
      reviews_count: 0,
      created_at: today
    };

    const specsColumn = {
      ...publicSpecs,
      __product_data: productDataBlob
    };

    await sql`
      INSERT INTO products (
        id, name_ar, name_en, category, brand, price, old_price, cost_price,
        stock_quantity, is_active, is_featured, is_preowned, battery_health,
        warranty, colors, storage_options, images, specs
      )
      VALUES (
        ${productId},
        ${nameAr},
        ${nameEn},
        ${String(p.category || 'accessories')},
        ${String(p.brand || 'Generic')},
        ${price},
        ${oldPrice},
        ${null},
        ${stockQty},
        ${isActive},
        ${false},
        ${false},
        ${null},
        ${'12 شهور'},
        ${JSON.stringify(Array.isArray(p.colors) ? p.colors : [])}::jsonb,
        ${'[]'}::jsonb,
        ${JSON.stringify(images)}::jsonb,
        ${JSON.stringify(specsColumn)}::jsonb
      )
      ON CONFLICT (id) DO UPDATE SET
        name_ar = EXCLUDED.name_ar,
        name_en = EXCLUDED.name_en,
        category = EXCLUDED.category,
        brand = EXCLUDED.brand,
        price = EXCLUDED.price,
        old_price = EXCLUDED.old_price,
        stock_quantity = EXCLUDED.stock_quantity,
        is_active = EXCLUDED.is_active,
        colors = EXCLUDED.colors,
        images = EXCLUDED.images,
        specs = EXCLUDED.specs,
        updated_at = NOW();
    `;
    inserted++;
    console.log(`  [${inserted}/${products.length}] Upserted ${productId} (${nameAr.slice(0, 42)}) | imgs=${images.length} | price=${price} | active=${isActive}`);
  }

  const [{ total: totalProducts }] = await sql`SELECT COUNT(*)::int AS total FROM products;`;
  console.log(`\n✅ Direct live products upsert complete: ${inserted} added/updated (failed external: ${failed?.length || 0}). Live store total = ${totalProducts}`);
}

main().catch(err => {
  console.error('❌ Failed direct import:', err);
  process.exit(1);
});
