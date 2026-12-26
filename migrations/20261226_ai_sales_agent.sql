-- AI Sales Agent infrastructure schema for JOE Store (WhatsApp Pro CRM integration)

CREATE TABLE IF NOT EXISTS ai_agent_conversations (
  id VARCHAR(140) PRIMARY KEY,
  channel VARCHAR(24) NOT NULL DEFAULT 'whatsapp',
  contact_jid VARCHAR(160) NOT NULL,
  phone VARCHAR(40),
  customer_id VARCHAR(120),
  customer_name VARCHAR(200),
  stage VARCHAR(40) NOT NULL DEFAULT 'new',
  bot_paused BOOLEAN NOT NULL DEFAULT false,
  paused_until TIMESTAMPTZ,
  pause_reason TEXT,
  pending_debounce_at TIMESTAMPTZ,
  debounce_lock_token VARCHAR(80),
  debounce_locked_at TIMESTAMPTZ,
  last_customer_msg_at TIMESTAMPTZ,
  last_bot_msg_at TIMESTAMPTZ,
  last_human_msg_at TIMESTAMPTZ,
  last_cart_token VARCHAR(80),
  followup_sent_at TIMESTAMPTZ,
  message_count INTEGER NOT NULL DEFAULT 0,
  summary TEXT,
  preferred_governorate VARCHAR(120),
  preferred_budget_max NUMERIC(12,2),
  metadata JSONB NOT NULL DEFAULT '{}'::jsonb,
  created_at TIMESTAMPTZ NOT NULL DEFAULT NOW(),
  updated_at TIMESTAMPTZ NOT NULL DEFAULT NOW()
);

CREATE INDEX IF NOT EXISTS idx_ai_conv_phone ON ai_agent_conversations(phone) WHERE phone IS NOT NULL;
ALTER TABLE ai_agent_conversations ADD COLUMN IF NOT EXISTS debounce_locked_at TIMESTAMPTZ;
CREATE INDEX IF NOT EXISTS idx_ai_conv_stage ON ai_agent_conversations(stage, updated_at DESC);
CREATE INDEX IF NOT EXISTS idx_ai_conv_updated ON ai_agent_conversations(updated_at DESC);
CREATE INDEX IF NOT EXISTS idx_ai_conv_followup ON ai_agent_conversations(stage, last_bot_msg_at) WHERE last_cart_token IS NOT NULL AND followup_sent_at IS NULL;

CREATE TABLE IF NOT EXISTS ai_agent_messages (
  id VARCHAR(160) PRIMARY KEY,
  conversation_id VARCHAR(140) NOT NULL REFERENCES ai_agent_conversations(id) ON DELETE CASCADE,
  direction VARCHAR(16) NOT NULL,
  sender_role VARCHAR(24) NOT NULL,
  text TEXT NOT NULL DEFAULT '',
  media_type VARCHAR(32) NOT NULL DEFAULT 'text',
  media_meta JSONB NOT NULL DEFAULT '{}'::jsonb,
  processed_by_ai BOOLEAN NOT NULL DEFAULT false,
  batch_id VARCHAR(80),
  ai_run_id VARCHAR(120),
  sent_status VARCHAR(24) NOT NULL DEFAULT 'received',
  error_message TEXT,
  created_at TIMESTAMPTZ NOT NULL DEFAULT NOW()
);

CREATE INDEX IF NOT EXISTS idx_ai_msg_conv_time ON ai_agent_messages(conversation_id, created_at DESC);
CREATE INDEX IF NOT EXISTS idx_ai_msg_unprocessed ON ai_agent_messages(conversation_id, created_at ASC) WHERE direction = 'inbound' AND processed_by_ai = false;

CREATE TABLE IF NOT EXISTS ai_agent_runs (
  id VARCHAR(120) PRIMARY KEY,
  conversation_id VARCHAR(140) NOT NULL,
  channel VARCHAR(24) NOT NULL DEFAULT 'whatsapp',
  langsmith_run_id VARCHAR(120),
  langsmith_trace_url TEXT,
  model_used VARCHAR(160),
  fallback_attempts JSONB NOT NULL DEFAULT '[]'::jsonb,
  tools_called JSONB NOT NULL DEFAULT '[]'::jsonb,
  input_batch JSONB NOT NULL DEFAULT '[]'::jsonb,
  output_replies JSONB NOT NULL DEFAULT '[]'::jsonb,
  guardrail_flags JSONB NOT NULL DEFAULT '[]'::jsonb,
  prompt_tokens INTEGER NOT NULL DEFAULT 0,
  completion_tokens INTEGER NOT NULL DEFAULT 0,
  total_tokens INTEGER NOT NULL DEFAULT 0,
  estimated_cost_usd NUMERIC(12,6) NOT NULL DEFAULT 0,
  latency_ms INTEGER NOT NULL DEFAULT 0,
  status VARCHAR(24) NOT NULL DEFAULT 'ok',
  error_message TEXT,
  created_at TIMESTAMPTZ NOT NULL DEFAULT NOW()
);

CREATE INDEX IF NOT EXISTS idx_ai_runs_conv ON ai_agent_runs(conversation_id, created_at DESC);
CREATE INDEX IF NOT EXISTS idx_ai_runs_created ON ai_agent_runs(created_at DESC);

CREATE TABLE IF NOT EXISTS ai_agent_cart_links (
  token VARCHAR(64) PRIMARY KEY,
  conversation_id VARCHAR(140),
  customer_phone VARCHAR(40),
  items JSONB NOT NULL DEFAULT '[]'::jsonb,
  coupon_code VARCHAR(80),
  governorate VARCHAR(120),
  note TEXT,
  status VARCHAR(24) NOT NULL DEFAULT 'active',
  opened_at TIMESTAMPTZ,
  converted_order_id VARCHAR(120),
  expires_at TIMESTAMPTZ NOT NULL DEFAULT (NOW() + INTERVAL '7 days'),
  created_at TIMESTAMPTZ NOT NULL DEFAULT NOW()
);

CREATE INDEX IF NOT EXISTS idx_ai_cart_phone ON ai_agent_cart_links(customer_phone, created_at DESC) WHERE customer_phone IS NOT NULL;

CREATE TABLE IF NOT EXISTS ai_agent_stock_requests (
  id VARCHAR(120) PRIMARY KEY,
  conversation_id VARCHAR(140),
  customer_phone VARCHAR(40),
  customer_name VARCHAR(200),
  product_id VARCHAR(120),
  requested_query TEXT NOT NULL,
  status VARCHAR(24) NOT NULL DEFAULT 'open',
  created_at TIMESTAMPTZ NOT NULL DEFAULT NOW()
);

CREATE INDEX IF NOT EXISTS idx_ai_stock_req_status ON ai_agent_stock_requests(status, created_at DESC);

CREATE TABLE IF NOT EXISTS ai_agent_cart_reminders (
  reminder_key VARCHAR(180) PRIMARY KEY,
  channel VARCHAR(24) NOT NULL DEFAULT 'whatsapp',
  phone VARCHAR(40),
  session_id VARCHAR(160),
  sent_at TIMESTAMPTZ NOT NULL DEFAULT NOW()
);

CREATE INDEX IF NOT EXISTS idx_ai_cart_reminders_phone_sent ON ai_agent_cart_reminders(phone, sent_at DESC) WHERE phone IS NOT NULL;
