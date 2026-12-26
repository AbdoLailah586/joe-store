import { extractTrustedClientIp } from './security.js';

function isUpstashConfigured() {
  return Boolean(
    process.env.UPSTASH_REDIS_REST_URL && process.env.UPSTASH_REDIS_REST_TOKEN
  );
}

export function extractClientIp(req) {
  return extractTrustedClientIp(req);
}

async function checkUpstashRateLimit(key, maxHits, windowSeconds, increment) {
  const baseUrl = String(process.env.UPSTASH_REDIS_REST_URL || '').replace(/\/$/, '');
  const token = String(process.env.UPSTASH_REDIS_REST_TOKEN || '');
  const safeKey = encodeURIComponent(`rl:${key}`);
  const controller = new AbortController();
  const timer = setTimeout(() => controller.abort(), 3000);
  try {
    if (!increment) {
      const res = await fetch(`${baseUrl}/get/${safeKey}`, {
        headers: { Authorization: `Bearer ${token}` },
        signal: controller.signal
      });
      const data = await res.json();
      const count = Number(data?.result || 0);
      return {
        allowed: count < maxHits,
        remaining: Math.max(0, maxHits - count),
        retryAfterSeconds: count >= maxHits ? windowSeconds : 0
      };
    }

    const pipeline = [
      ['INCR', `rl:${key}`],
      ['EXPIRE', `rl:${key}`, String(windowSeconds), 'NX'],
      ['TTL', `rl:${key}`]
    ];
    const res = await fetch(`${baseUrl}/pipeline`, {
      method: 'POST',
      headers: {
        Authorization: `Bearer ${token}`,
        'Content-Type': 'application/json'
      },
      body: JSON.stringify(pipeline),
      signal: controller.signal
    });
    const out = await res.json();
    const count = Number(out?.[0]?.result || 1);
    const ttl = Math.max(1, Number(out?.[2]?.result || windowSeconds));
    return {
      allowed: count <= maxHits,
      remaining: Math.max(0, maxHits - count),
      retryAfterSeconds: count > maxHits ? ttl : 0
    };
  } finally {
    clearTimeout(timer);
  }
}

export async function checkRateLimit(sql, opts) {
  const maxHits = Math.max(1, opts.maxHits);
  const windowSeconds = Math.max(30, opts.windowSeconds);
  const blockSeconds = Math.max(windowSeconds, opts.blockSeconds || windowSeconds);
  const increment = opts.increment !== false;
  const cleanKey = `rl:${String(opts.key || 'global').slice(0, 180)}`;

  if (isUpstashConfigured()) {
    try {
      return await checkUpstashRateLimit(cleanKey, maxHits, windowSeconds, increment);
    } catch (err) {
      console.warn('[rateLimit] Upstash unavailable, falling back to Postgres:', err?.message || 'error');
    }
  }

  try {
    const existingRows = await sql`
      SELECT hits, window_start, blocked_until
      FROM security_rate_limits
      WHERE rate_key = ${cleanKey}
      LIMIT 1;
    `;
    const nowMs = Date.now();
    const row = existingRows?.[0];
    if (row?.blocked_until && new Date(row.blocked_until).getTime() > nowMs) {
      const retryAfterSeconds = Math.max(1, Math.ceil((new Date(row.blocked_until).getTime() - nowMs) / 1000));
      return { allowed: false, remaining: 0, retryAfterSeconds };
    }

    if (!increment) {
      const windowExpired =
        !row?.window_start ||
        nowMs - new Date(row.window_start).getTime() > windowSeconds * 1000;
      const currentHits = windowExpired ? 0 : Number(row?.hits || 0);
      return {
        allowed: currentHits < maxHits,
        remaining: Math.max(0, maxHits - currentHits),
        retryAfterSeconds: currentHits >= maxHits ? windowSeconds : 0
      };
    }

    // Single atomic upsert eliminates TOCTOU race conditions under concurrent requests.
    const upserted = await sql`
      INSERT INTO security_rate_limits (rate_key, hits, window_start, blocked_until)
      VALUES (${cleanKey}, 1, NOW(), NULL)
      ON CONFLICT (rate_key) DO UPDATE SET
        hits = CASE
          WHEN security_rate_limits.window_start < NOW() - (${windowSeconds}::text || ' seconds')::interval THEN 1
          ELSE security_rate_limits.hits + 1
        END,
        window_start = CASE
          WHEN security_rate_limits.window_start < NOW() - (${windowSeconds}::text || ' seconds')::interval THEN NOW()
          ELSE security_rate_limits.window_start
        END,
        blocked_until = CASE
          WHEN security_rate_limits.window_start < NOW() - (${windowSeconds}::text || ' seconds')::interval THEN NULL
          WHEN security_rate_limits.hits + 1 > ${maxHits} THEN NOW() + (${blockSeconds}::text || ' seconds')::interval
          ELSE NULL
        END
      RETURNING hits, blocked_until;
    `;
    const nextHits = Number(upserted?.[0]?.hits || 1);
    const shouldBlock = nextHits > maxHits;

    return {
      allowed: !shouldBlock,
      remaining: Math.max(0, maxHits - nextHits),
      retryAfterSeconds: shouldBlock ? blockSeconds : 0
    };
  } catch (err) {
    console.error('[rateLimit] Postgres rate-limit query failed:', err?.code || err?.message || 'db_error');
    return { allowed: true, remaining: maxHits, retryAfterSeconds: 0, degraded: true };
  }
}

export async function clearRateLimit(sql, key) {
  try {
    await sql`DELETE FROM security_rate_limits WHERE rate_key = ${`rl:${String(key || '').slice(0, 180)}`};`;
  } catch (err) {
    console.warn('[rateLimit] clearRateLimit failed:', err?.code || err?.message || 'db_error');
  }
}
