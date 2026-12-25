-- Scraped Supplier Catalog Staging Table Migration
-- Stores full multi-image product data scraped from external supplier/brand websites
-- without contaminating the live JOE Store `products` table until explicitly approved.

CREATE EXTENSION IF NOT EXISTS pg_trgm;

CREATE TABLE IF NOT EXISTS scraped_products (
  id VARCHAR(140) PRIMARY KEY,
  source_site VARCHAR(60) NOT NULL,
  source_domain VARCHAR(160) NOT NULL,
  source_url TEXT NOT NULL UNIQUE,
  source_product_id VARCHAR(160),
  sku VARCHAR(140),
  model_name VARCHAR(200),
  name_ar VARCHAR(350) NOT NULL,
  name_en VARCHAR(350) NOT NULL,
  brand VARCHAR(140) NOT NULL,
  source_category TEXT NOT NULL DEFAULT '',
  source_categories JSONB NOT NULL DEFAULT '[]'::jsonb,
  suggested_category VARCHAR(80) NOT NULL DEFAULT 'accessories',
  source_price NUMERIC(12, 2),
  source_currency VARCHAR(16) NOT NULL DEFAULT 'EGP',
  source_in_stock BOOLEAN NOT NULL DEFAULT true,
  images JSONB NOT NULL DEFAULT '[]'::jsonb,
  description_ar TEXT NOT NULL DEFAULT '',
  description_en TEXT NOT NULL DEFAULT '',
  features JSONB NOT NULL DEFAULT '[]'::jsonb,
  specs JSONB NOT NULL DEFAULT '{}'::jsonb,
  variants JSONB NOT NULL DEFAULT '[]'::jsonb,
  extra_data JSONB NOT NULL DEFAULT '{}'::jsonb,
  status VARCHAR(32) NOT NULL DEFAULT 'pending',
  matched_product_id VARCHAR(100),
  approved_product_id VARCHAR(100),
  approved_at TIMESTAMPTZ,
  approved_by VARCHAR(100),
  scraped_at TIMESTAMPTZ NOT NULL DEFAULT NOW(),
  updated_at TIMESTAMPTZ NOT NULL DEFAULT NOW()
);

CREATE INDEX IF NOT EXISTS idx_scraped_products_site ON scraped_products(source_site);
CREATE INDEX IF NOT EXISTS idx_scraped_products_status ON scraped_products(status);
CREATE INDEX IF NOT EXISTS idx_scraped_products_brand ON scraped_products(brand);
CREATE INDEX IF NOT EXISTS idx_scraped_products_category ON scraped_products(suggested_category);
CREATE INDEX IF NOT EXISTS idx_scraped_products_matched ON scraped_products(matched_product_id) WHERE matched_product_id IS NOT NULL;
CREATE INDEX IF NOT EXISTS idx_scraped_products_search_trgm
  ON scraped_products USING gin (name_ar gin_trgm_ops, name_en gin_trgm_ops, brand gin_trgm_ops);
