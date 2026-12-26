let schemaReadyPromise: Promise<void> | null = null;

async function runAiAgentSchemaDdl(sql: any): Promise<void> {
  await sql.query(`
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
  `);
  await sql.query(`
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
  `);
  await sql.query(`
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
  `);
  await sql.query(`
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
  `);
  await sql.query(`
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
  `);
  await sql.query(`
    CREATE TABLE IF NOT EXISTS ai_agent_cart_reminders (
      reminder_key VARCHAR(180) PRIMARY KEY,
      channel VARCHAR(24) NOT NULL DEFAULT 'whatsapp',
      phone VARCHAR(40),
      session_id VARCHAR(160),
      sent_at TIMESTAMPTZ NOT NULL DEFAULT NOW()
    );
  `);
  await sql.query(`ALTER TABLE ai_agent_conversations ADD COLUMN IF NOT EXISTS debounce_locked_at TIMESTAMPTZ;`).catch(() => {});
  await sql.query(`CREATE INDEX IF NOT EXISTS idx_ai_conv_phone ON ai_agent_conversations(phone) WHERE phone IS NOT NULL;`).catch(() => {});
  await sql.query(`CREATE INDEX IF NOT EXISTS idx_ai_conv_stage ON ai_agent_conversations(stage, updated_at DESC);`).catch(() => {});
  await sql.query(`CREATE INDEX IF NOT EXISTS idx_ai_conv_updated ON ai_agent_conversations(updated_at DESC);`).catch(() => {});
  await sql.query(`CREATE INDEX IF NOT EXISTS idx_ai_conv_followup ON ai_agent_conversations(stage, last_bot_msg_at) WHERE last_cart_token IS NOT NULL AND followup_sent_at IS NULL;`).catch(() => {});
  await sql.query(`CREATE INDEX IF NOT EXISTS idx_ai_msg_conv_time ON ai_agent_messages(conversation_id, created_at DESC);`).catch(() => {});
  await sql.query(`CREATE INDEX IF NOT EXISTS idx_ai_msg_unprocessed ON ai_agent_messages(conversation_id, created_at ASC) WHERE direction = 'inbound' AND processed_by_ai = false;`).catch(() => {});
  await sql.query(`CREATE INDEX IF NOT EXISTS idx_ai_runs_conv ON ai_agent_runs(conversation_id, created_at DESC);`).catch(() => {});
  await sql.query(`CREATE INDEX IF NOT EXISTS idx_ai_runs_created ON ai_agent_runs(created_at DESC);`).catch(() => {});
  await sql.query(`CREATE INDEX IF NOT EXISTS idx_ai_cart_phone ON ai_agent_cart_links(customer_phone, created_at DESC) WHERE customer_phone IS NOT NULL;`).catch(() => {});
  await sql.query(`CREATE INDEX IF NOT EXISTS idx_ai_stock_req_status ON ai_agent_stock_requests(status, created_at DESC);`).catch(() => {});
  await sql.query(`CREATE INDEX IF NOT EXISTS idx_ai_cart_reminders_phone_sent ON ai_agent_cart_reminders(phone, sent_at DESC) WHERE phone IS NOT NULL;`).catch(() => {});
}

export function ensureAiAgentSchema(sql: any): Promise<void> {
  if (!schemaReadyPromise) {
    schemaReadyPromise = runAiAgentSchemaDdl(sql).catch(err => {
      schemaReadyPromise = null;
      throw err;
    });
  }
  return schemaReadyPromise;
}

export async function getAiAgentAnalytics(sql: any) {
  const [convStats, runStats, cartStats, stockStats, topStages] = await Promise.all([
    sql`
      SELECT
        COUNT(*)::int AS total_conversations,
        COUNT(*) FILTER (WHERE channel = 'whatsapp')::int AS whatsapp_conversations,
        COUNT(*) FILTER (WHERE bot_paused = true)::int AS paused_conversations,
        COUNT(*) FILTER (WHERE stage = 'handoff')::int AS handoff_conversations,
        COUNT(*) FILTER (WHERE stage = 'cart_sent')::int AS cart_sent_conversations,
        COUNT(*) FILTER (WHERE stage = 'ordered')::int AS ordered_conversations
      FROM ai_agent_conversations
    `,
    sql`
      SELECT
        COUNT(*)::int AS total_runs,
        COUNT(*) FILTER (WHERE status = 'error')::int AS error_runs,
        COUNT(*) FILTER (WHERE status = 'handoff')::int AS handoff_runs,
        COUNT(*) FILTER (WHERE status = 'blocked')::int AS blocked_runs,
        COALESCE(SUM(total_tokens), 0)::bigint AS total_tokens,
        COALESCE(SUM(estimated_cost_usd), 0)::numeric(12,6) AS total_cost_usd,
        COALESCE(ROUND(AVG(latency_ms))::int, 0) AS avg_latency_ms
      FROM ai_agent_runs
      WHERE created_at >= NOW() - INTERVAL '30 days'
    `,
    sql`
      SELECT
        COUNT(*)::int AS total_cart_links,
        COUNT(*) FILTER (WHERE opened_at IS NOT NULL)::int AS opened_cart_links,
        COUNT(*) FILTER (WHERE status = 'converted')::int AS converted_cart_links
      FROM ai_agent_cart_links
    `,
    sql`
      SELECT
        COUNT(*) FILTER (WHERE status = 'open')::int AS open_stock_requests,
        COUNT(*)::int AS total_stock_requests
      FROM ai_agent_stock_requests
    `,
    sql`
      SELECT stage, COUNT(*)::int AS cnt
      FROM ai_agent_conversations
      GROUP BY stage
      ORDER BY cnt DESC
    `,
  ]);

  return {
    conversations: convStats[0] || {},
    runs_30d: runStats[0] || {},
    carts: cartStats[0] || {},
    stock_requests: stockStats[0] || {},
    stages: topStages || [],
  };
}
