import { randomBytes } from 'node:crypto';

export const DEFAULT_POINTS_SETTINGS = Object.freeze({
  enabled: true,
  welcome_bonus_points: 50,
  welcome_discount_code: '',
  points_per_100_egp: 5,
  min_order_amount_for_points: 0,
  review_bonus_points: 20,
  award_review_on_approval: true,
  expiry_months: 6,
  egp_per_point: 1,
  min_redeem_points: 20,
  max_redeem_percent_of_order: 50,
  award_order_on: 'order_placed'
});

function numOr(val, fallback, min = 0, max = 1_000_000) {
  const n = Number(val);
  if (!Number.isFinite(n)) return fallback;
  return Math.max(min, Math.min(max, n));
}

export function resolvePointsSettings(settings) {
  const raw =
    settings?.points_settings && typeof settings.points_settings === 'object'
      ? settings.points_settings
      : {};
  return {
    enabled: raw.enabled !== false,
    welcome_bonus_points: Math.round(numOr(raw.welcome_bonus_points, DEFAULT_POINTS_SETTINGS.welcome_bonus_points, 0, 100000)),
    welcome_discount_code: typeof raw.welcome_discount_code === 'string' ? raw.welcome_discount_code.trim().toUpperCase().slice(0, 80) : '',
    points_per_100_egp: numOr(raw.points_per_100_egp, DEFAULT_POINTS_SETTINGS.points_per_100_egp, 0, 10000),
    min_order_amount_for_points: Math.round(numOr(raw.min_order_amount_for_points, DEFAULT_POINTS_SETTINGS.min_order_amount_for_points, 0, 1000000)),
    review_bonus_points: Math.round(numOr(raw.review_bonus_points, DEFAULT_POINTS_SETTINGS.review_bonus_points, 0, 100000)),
    award_review_on_approval: raw.award_review_on_approval !== false,
    expiry_months: Math.round(numOr(raw.expiry_months, DEFAULT_POINTS_SETTINGS.expiry_months, 0, 120)),
    egp_per_point: numOr(raw.egp_per_point, DEFAULT_POINTS_SETTINGS.egp_per_point, 0.01, 1000),
    min_redeem_points: Math.round(numOr(raw.min_redeem_points, DEFAULT_POINTS_SETTINGS.min_redeem_points, 1, 100000)),
    max_redeem_percent_of_order: Math.round(numOr(raw.max_redeem_percent_of_order, DEFAULT_POINTS_SETTINGS.max_redeem_percent_of_order, 1, 100)),
    award_order_on: raw.award_order_on === 'delivered' ? 'delivered' : 'order_placed'
  };
}

let pointsSchemaEnsured = false;
export async function ensurePointsSchema(sql) {
  if (pointsSchemaEnsured || typeof sql !== 'function') return;
  try {
    if (typeof sql.query === 'function') {
      await sql.query(`
        CREATE TABLE IF NOT EXISTS loyalty_points_ledger (
          id VARCHAR(120) PRIMARY KEY,
          user_id VARCHAR(120) NOT NULL,
          points INT NOT NULL,
          remaining_points INT NOT NULL DEFAULT 0,
          source VARCHAR(50) NOT NULL,
          reference_id VARCHAR(160),
          note TEXT,
          expires_at TIMESTAMPTZ,
          created_by VARCHAR(120),
          created_at TIMESTAMPTZ NOT NULL DEFAULT NOW()
        );
      `);
      await sql.query(`CREATE INDEX IF NOT EXISTS idx_loyalty_user_created ON loyalty_points_ledger(user_id, created_at DESC);`);
      await sql.query(`CREATE INDEX IF NOT EXISTS idx_loyalty_user_active ON loyalty_points_ledger(user_id, expires_at ASC) WHERE remaining_points > 0;`);
      await sql.query(`CREATE UNIQUE INDEX IF NOT EXISTS idx_loyalty_unique_claim ON loyalty_points_ledger(user_id, source, reference_id) WHERE reference_id IS NOT NULL;`);
    }
    pointsSchemaEnsured = true;
  } catch {
    // Do not block mock SQL or read paths
  }
}

export function computeExpiryDate(expiryMonths) {
  const m = Math.round(Number(expiryMonths || 0));
  if (!Number.isFinite(m) || m <= 0) return null;
  const d = new Date();
  d.setMonth(d.getMonth() + m);
  return d.toISOString();
}

export function calculateOrderEarnedPoints(eligibleAmount, settings) {
  const cfg = resolvePointsSettings(settings);
  if (!cfg.enabled || cfg.points_per_100_egp <= 0) return 0;
  const amount = Math.max(0, Number(eligibleAmount || 0));
  if (amount < cfg.min_order_amount_for_points) return 0;
  return Math.max(0, Math.floor((amount / 100) * cfg.points_per_100_egp));
}

export function calculateServerPointsRedemption({ activeBalance, subtotalAfterCoupon, requestedPoints, settings }) {
  const cfg = resolvePointsSettings(settings);
  if (!cfg.enabled) {
    return { pointsUsed: 0, discountEgp: 0, error: 'نظام النقاط متوقف حالياً.' };
  }
  const balance = Math.max(0, Math.floor(Number(activeBalance || 0)));
  const cleanSubtotal = Math.max(0, Number(subtotalAfterCoupon || 0));
  const maxDiscountByPercent = Math.floor((cleanSubtotal * cfg.max_redeem_percent_of_order) / 100);
  const maxPointsByOrder = Math.floor(maxDiscountByPercent / cfg.egp_per_point);
  const maxAllowedPoints = Math.min(balance, maxPointsByOrder);

  const requested = requestedPoints === undefined || requestedPoints === null
    ? maxAllowedPoints
    : Math.floor(Number(requestedPoints || 0));

  if (!Number.isFinite(requested) || requested <= 0) {
    return { pointsUsed: 0, discountEgp: 0 };
  }
  if (balance < cfg.min_redeem_points) {
    return { pointsUsed: 0, discountEgp: 0, error: `الحد الأدنى لاستبدال النقاط هو ${cfg.min_redeem_points} نقطة.` };
  }
  const pointsUsed = Math.min(requested, maxAllowedPoints);
  if (pointsUsed < cfg.min_redeem_points) {
    return { pointsUsed: 0, discountEgp: 0, error: `الحد الأدنى لاستبدال النقاط هو ${cfg.min_redeem_points} نقطة.` };
  }
  const discountEgp = Math.max(0, Math.min(cleanSubtotal, Math.round(pointsUsed * cfg.egp_per_point)));
  return { pointsUsed, discountEgp };
}

export async function getStoreSettingsDirect(sql) {
  if (typeof sql !== 'function') return null;
  try {
    const rows = await sql`SELECT data FROM store_settings WHERE id = 'main' LIMIT 1;`;
    return rows?.[0]?.data || null;
  } catch {
    return null;
  }
}

export async function grantPoints(sql, { userId, points, source, referenceId, note, expiryMonths, createdBy }) {
  if (typeof sql !== 'function' || !userId) return null;
  const pts = Math.round(Number(points || 0));
  if (!Number.isFinite(pts) || pts <= 0) return null;
  await ensurePointsSchema(sql);
  const id = `pts-${Date.now()}-${randomBytes(4).toString('hex')}`;
  const expiresAt = computeExpiryDate(expiryMonths);
  const cleanRef = referenceId ? String(referenceId).slice(0, 160) : null;
  const rows = await sql`
    INSERT INTO loyalty_points_ledger (id, user_id, points, remaining_points, source, reference_id, note, expires_at, created_by, created_at)
    VALUES (${id}, ${String(userId)}, ${pts}, ${pts}, ${String(source)}, ${cleanRef}, ${note ? String(note).slice(0, 400) : null}, ${expiresAt}, ${createdBy || null}, NOW())
    ON CONFLICT DO NOTHING
    RETURNING *;
  `.catch(() => []);
  return Array.isArray(rows) ? rows[0] || null : null;
}

export async function grantWelcomeBonusPoints(sql, userId, settings) {
  if (!userId || typeof sql !== 'function') return null;
  const resolvedSettings = settings || (await getStoreSettingsDirect(sql));
  const cfg = resolvePointsSettings(resolvedSettings);
  if (!cfg.enabled || cfg.welcome_bonus_points <= 0) return null;
  return grantPoints(sql, {
    userId,
    points: cfg.welcome_bonus_points,
    source: 'welcome_bonus',
    referenceId: `welcome:${userId}`,
    note: `مكافأة ترحيبية لفتح حساب جديد (+${cfg.welcome_bonus_points} نقطة)`,
    expiryMonths: cfg.expiry_months
  });
}

export async function getUserPointsSummary(sql, userId, settings) {
  const cfg = resolvePointsSettings(settings);
  if (!userId || typeof sql !== 'function') {
    return {
      enabled: cfg.enabled,
      active_balance: 0,
      egp_value: 0,
      total_earned: 0,
      total_redeemed: 0,
      expired_points: 0,
      next_expiry: null,
      ledger: [],
      settings: cfg
    };
  }
  await ensurePointsSchema(sql);

  const [aggRows, expRows, ledgerRows] = await Promise.all([
    sql`
      SELECT
        COALESCE(SUM(CASE WHEN remaining_points > 0 AND (expires_at IS NULL OR expires_at > NOW()) THEN remaining_points ELSE 0 END), 0)::int AS active_balance,
        COALESCE(SUM(CASE WHEN points > 0 THEN points ELSE 0 END), 0)::int AS total_earned,
        COALESCE(SUM(CASE WHEN source = 'order_redeem' THEN ABS(points) ELSE 0 END), 0)::int AS total_redeemed,
        COALESCE(SUM(CASE WHEN remaining_points > 0 AND expires_at IS NOT NULL AND expires_at <= NOW() THEN remaining_points ELSE 0 END), 0)::int AS expired_points
      FROM loyalty_points_ledger
      WHERE user_id = ${String(userId)};
    `.catch(() => []),
    sql`
      SELECT remaining_points, expires_at
      FROM loyalty_points_ledger
      WHERE user_id = ${String(userId)}
        AND remaining_points > 0
        AND expires_at IS NOT NULL
        AND expires_at > NOW()
      ORDER BY expires_at ASC
      LIMIT 1;
    `.catch(() => []),
    sql`
      SELECT id, points, remaining_points, source, reference_id, note, expires_at, created_at
      FROM loyalty_points_ledger
      WHERE user_id = ${String(userId)}
      ORDER BY created_at DESC
      LIMIT 60;
    `.catch(() => [])
  ]);

  const agg = aggRows?.[0] || {};
  const activeBalance = Math.max(0, Number(agg.active_balance || 0));
  const nextExp = expRows?.[0]
    ? { points: Number(expRows[0].remaining_points || 0), expires_at: expRows[0].expires_at }
    : null;

  return {
    enabled: cfg.enabled,
    active_balance: activeBalance,
    egp_value: Math.round(activeBalance * cfg.egp_per_point * 100) / 100,
    total_earned: Number(agg.total_earned || 0),
    total_redeemed: Number(agg.total_redeemed || 0),
    expired_points: Number(agg.expired_points || 0),
    next_expiry: nextExp,
    ledger: Array.isArray(ledgerRows) ? ledgerRows : [],
    settings: cfg
  };
}

export async function redeemPointsFifo(sql, { userId, pointsToRedeem, orderNumber }) {
  if (typeof sql !== 'function' || !userId) return { ok: false, redeemed: 0 };
  const target = Math.floor(Number(pointsToRedeem || 0));
  if (!Number.isFinite(target) || target <= 0) return { ok: true, redeemed: 0 };
  await ensurePointsSchema(sql);

  const batches = await sql`
    SELECT id, remaining_points
    FROM loyalty_points_ledger
    WHERE user_id = ${String(userId)}
      AND remaining_points > 0
      AND (expires_at IS NULL OR expires_at > NOW())
    ORDER BY expires_at ASC NULLS LAST, created_at ASC
    LIMIT 100;
  `.catch(() => []);

  const totalAvailable = (batches || []).reduce((s, b) => s + Number(b.remaining_points || 0), 0);
  if (totalAvailable < target) {
    return { ok: false, redeemed: 0 };
  }

  let remaining = target;
  for (const batch of batches || []) {
    if (remaining <= 0) break;
    const avail = Number(batch.remaining_points || 0);
    if (avail <= 0) continue;
    const take = Math.min(avail, remaining);
    const updated = await sql`
      UPDATE loyalty_points_ledger
      SET remaining_points = remaining_points - ${take}
      WHERE id = ${batch.id} AND remaining_points >= ${take}
      RETURNING id;
    `.catch(() => []);
    if (updated?.length) {
      remaining -= take;
    }
  }

  if (remaining > 0) {
    // Partial deduction race fallback: restore deducted amount and fail cleanly
    const deducted = target - remaining;
    if (deducted > 0) {
      await grantPoints(sql, {
        userId,
        points: deducted,
        source: 'refund_restore',
        referenceId: `race-restore:${orderNumber}:${Date.now()}`,
        note: `استرجاع نقاط بعد تعذر إتمام الطلب #${orderNumber}`,
        expiryMonths: 6
      }).catch(() => {});
    }
    return { ok: false, redeemed: 0 };
  }

  const redeemId = `pts-${Date.now()}-${randomBytes(4).toString('hex')}`;
  await sql`
    INSERT INTO loyalty_points_ledger (id, user_id, points, remaining_points, source, reference_id, note, expires_at, created_at)
    VALUES (${redeemId}, ${String(userId)}, ${-target}, 0, 'order_redeem', ${String(orderNumber)}, ${`استبدال نقاط للحصول على خصم في الطلب #${orderNumber}`}, NULL, NOW())
    ON CONFLICT DO NOTHING;
  `.catch(() => {});

  return { ok: true, redeemed: target };
}

export async function reverseOrderPoints(sql, orderNumber, settings) {
  if (typeof sql !== 'function' || !orderNumber) return;
  await ensurePointsSchema(sql);
  const ordRef = String(orderNumber).trim();

  // 1. Restore any points redeemed on this order
  const redeemedRows = await sql`
    SELECT user_id, points
    FROM loyalty_points_ledger
    WHERE source = 'order_redeem' AND reference_id = ${ordRef}
    LIMIT 1;
  `.catch(() => []);
  if (redeemedRows?.[0]) {
    const uid = redeemedRows[0].user_id;
    const ptsToRestore = Math.abs(Number(redeemedRows[0].points || 0));
    const cfg = resolvePointsSettings(settings);
    if (ptsToRestore > 0) {
      await grantPoints(sql, {
        userId: uid,
        points: ptsToRestore,
        source: 'refund_restore',
        referenceId: `restore:${ordRef}`,
        note: `استرجاع نقاط مستبدلة بعد إلغاء الطلب #${ordRef}`,
        expiryMonths: cfg.expiry_months
      }).catch(() => {});
    }
  }

  // 2. Claw back any points earned on this order
  const rewardRows = await sql`
    SELECT id, user_id, points, remaining_points
    FROM loyalty_points_ledger
    WHERE source = 'order_reward' AND reference_id = ${ordRef}
    LIMIT 1;
  `.catch(() => []);
  if (rewardRows?.[0]) {
    const row = rewardRows[0];
    const uid = row.user_id;
    const earnedPts = Math.max(0, Number(row.points || 0));
    const revId = `pts-rev-${Date.now()}-${randomBytes(3).toString('hex')}`;
    await sql`
      UPDATE loyalty_points_ledger
      SET remaining_points = 0
      WHERE id = ${row.id};
    `.catch(() => {});
    await sql`
      INSERT INTO loyalty_points_ledger (id, user_id, points, remaining_points, source, reference_id, note, created_at)
      VALUES (${revId}, ${uid}, ${-earnedPts}, 0, 'order_cancel_reversal', ${`cancel:${ordRef}`}, ${`سحب نقاط الطلب الملغي #${ordRef}`}, NOW())
      ON CONFLICT DO NOTHING;
    `.catch(() => {});
  }
}

export async function getAdminPointsOverview(sql, settings) {
  const cfg = resolvePointsSettings(settings);
  if (typeof sql !== 'function') {
    return {
      settings: cfg,
      summary: { total_active_points: 0, total_earned_points: 0, total_redeemed_points: 0, participating_users: 0 },
      customers: [],
      recent_ledger: []
    };
  }
  await ensurePointsSchema(sql);

  const [sumRows, customerRows, ledgerRows] = await Promise.all([
    sql`
      SELECT
        COALESCE(SUM(CASE WHEN remaining_points > 0 AND (expires_at IS NULL OR expires_at > NOW()) THEN remaining_points ELSE 0 END), 0)::int AS total_active_points,
        COALESCE(SUM(CASE WHEN points > 0 THEN points ELSE 0 END), 0)::int AS total_earned_points,
        COALESCE(SUM(CASE WHEN source = 'order_redeem' THEN ABS(points) ELSE 0 END), 0)::int AS total_redeemed_points,
        COUNT(DISTINCT user_id)::int AS participating_users
      FROM loyalty_points_ledger;
    `.catch(() => []),
    sql`
      SELECT
        u.id,
        u.name,
        u.phone,
        u.email,
        u.provider,
        u.created_at,
        COALESCE(SUM(CASE WHEN l.remaining_points > 0 AND (l.expires_at IS NULL OR l.expires_at > NOW()) THEN l.remaining_points ELSE 0 END), 0)::int AS active_points,
        COALESCE(SUM(CASE WHEN l.points > 0 THEN l.points ELSE 0 END), 0)::int AS total_earned,
        COALESCE(SUM(CASE WHEN l.source = 'order_redeem' THEN ABS(l.points) ELSE 0 END), 0)::int AS total_redeemed,
        MIN(CASE WHEN l.remaining_points > 0 AND l.expires_at IS NOT NULL AND l.expires_at > NOW() THEN l.expires_at ELSE NULL END) AS next_expiry_at
      FROM users u
      LEFT JOIN loyalty_points_ledger l ON l.user_id = u.id
      GROUP BY u.id
      ORDER BY active_points DESC, u.created_at DESC
      LIMIT 200;
    `.catch(() => []),
    sql`
      SELECT l.id, l.user_id, l.points, l.remaining_points, l.source, l.reference_id, l.note, l.expires_at, l.created_at,
             u.name AS user_name, u.phone AS user_phone
      FROM loyalty_points_ledger l
      LEFT JOIN users u ON u.id = l.user_id
      ORDER BY l.created_at DESC
      LIMIT 100;
    `.catch(() => [])
  ]);

  return {
    settings: cfg,
    summary: sumRows?.[0] || { total_active_points: 0, total_earned_points: 0, total_redeemed_points: 0, participating_users: 0 },
    customers: Array.isArray(customerRows) ? customerRows : [],
    recent_ledger: Array.isArray(ledgerRows) ? ledgerRows : []
  };
}

export async function adminAdjustCustomerPoints(sql, { userId, deltaPoints, note, expiryMonths, actorId }) {
  if (typeof sql !== 'function' || !userId) return { success: false, error: 'بيانات غير صالحة.' };
  const delta = Math.round(Number(deltaPoints || 0));
  if (!Number.isFinite(delta) || delta === 0) return { success: false, error: 'أدخل عدد نقاط صحيحاً غير صفر.' };
  await ensurePointsSchema(sql);

  if (delta > 0) {
    const row = await grantPoints(sql, {
      userId,
      points: delta,
      source: 'admin_grant',
      referenceId: null,
      note: note || `إضافة نقاط مكافأة من الإدارة (+${delta})`,
      expiryMonths: expiryMonths ?? 6,
      createdBy: actorId
    });
    return row ? { success: true, entry: row } : { success: false, error: 'تعذر إضافة النقاط.' };
  }

  // Deduct FIFO up to available points
  const toDeduct = Math.abs(delta);
  const batches = await sql`
    SELECT id, remaining_points
    FROM loyalty_points_ledger
    WHERE user_id = ${String(userId)}
      AND remaining_points > 0
      AND (expires_at IS NULL OR expires_at > NOW())
    ORDER BY expires_at ASC NULLS LAST, created_at ASC
    LIMIT 100;
  `.catch(() => []);
  const avail = (batches || []).reduce((s, b) => s + Number(b.remaining_points || 0), 0);
  if (avail < toDeduct) {
    return { success: false, error: `رصيد العميل الحالي (${avail} نقطة) أقل من القيمة المطلوب خصمها.` };
  }
  let rem = toDeduct;
  for (const b of batches || []) {
    if (rem <= 0) break;
    const take = Math.min(Number(b.remaining_points || 0), rem);
    if (take <= 0) continue;
    await sql`UPDATE loyalty_points_ledger SET remaining_points = remaining_points - ${take} WHERE id = ${b.id}`.catch(() => {});
    rem -= take;
  }
  const id = `pts-${Date.now()}-${randomBytes(4).toString('hex')}`;
  const rows = await sql`
    INSERT INTO loyalty_points_ledger (id, user_id, points, remaining_points, source, reference_id, note, created_by, created_at)
    VALUES (${id}, ${String(userId)}, ${-toDeduct}, 0, 'admin_deduct', NULL, ${note || `خصم نقاط من الإدارة (-${toDeduct})`}, ${actorId || null}, NOW())
    RETURNING *;
  `.catch(() => []);
  return { success: true, entry: rows?.[0] };
}
