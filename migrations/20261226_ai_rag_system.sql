-- Hybrid RAG Knowledge Base (pgvector + pg_trgm) for JOE Store AI Sales Agent

CREATE EXTENSION IF NOT EXISTS vector;
CREATE EXTENSION IF NOT EXISTS pg_trgm;

CREATE TABLE IF NOT EXISTS ai_rag_chunks (
  id VARCHAR(180) PRIMARY KEY,
  collection VARCHAR(40) NOT NULL, -- sales_playbook | products_catalog | store_policies | custom_knowledge
  title VARCHAR(300) NOT NULL,
  source_book VARCHAR(200),
  product_id VARCHAR(140),
  content TEXT NOT NULL,
  content_hash VARCHAR(64) NOT NULL,
  tags TEXT[] NOT NULL DEFAULT '{}',
  embedding vector(768),
  embedding_model VARCHAR(80),
  active BOOLEAN NOT NULL DEFAULT true,
  updated_at TIMESTAMPTZ NOT NULL DEFAULT NOW()
);

CREATE INDEX IF NOT EXISTS idx_ai_rag_collection ON ai_rag_chunks(collection) WHERE active = true;
CREATE INDEX IF NOT EXISTS idx_ai_rag_product ON ai_rag_chunks(product_id) WHERE product_id IS NOT NULL;
CREATE INDEX IF NOT EXISTS idx_ai_rag_content_trgm ON ai_rag_chunks USING gin (content gin_trgm_ops);
CREATE INDEX IF NOT EXISTS idx_ai_rag_title_trgm ON ai_rag_chunks USING gin (title gin_trgm_ops);
CREATE INDEX IF NOT EXISTS idx_ai_rag_embedding_hnsw ON ai_rag_chunks USING hnsw (embedding vector_cosine_ops);
