export interface ParsedPaymentAttempt {
  id: string;
  order_number: string;
  provider: string;
  payment_method: string;
  amount: number;
  currency: string;
  raw_status: string;
  effective_status: 'paid' | 'failed' | 'pending' | 'abandoned';
  intention_order_id: string | null;
  gateway_txn_id: string | null;
  integration_id: string | null;
  has_webhook: boolean;
  is_3d_secure: boolean | null;
  source_type: string | null;
  source_sub_type: string | null;
  source_last4: string | null;
  wallet_issuer: string | null;
  issuer_bank: string | null;
  txn_response_code: string | null;
  acq_response_code: string | null;
  http_status_code: number | null;
  error_cause: string | null;
  gateway_message: string | null;
  friendly_reason_ar: string;
  created_at: string;
  updated_at: string;
  duration_seconds: number;
}

export interface PaymentAttemptGroup {
  order_number: string;
  in_orders: boolean;
  source: 'orders' | 'pending_checkouts' | 'orphan';
  customer_name: string;
  customer_phone: string;
  customer_email: string | null;
  governorate: string;
  city: string;
  address_details: string;
  items: Array<{ name: string; quantity: number; price: number }>;
  order_total: number;
  deposit_amount: number;
  payment_scope: 'deposit' | 'full';
  payment_method: string;
  order_status: string;
  payment_status: string;
  overall_status: 'paid' | 'failed' | 'pending' | 'abandoned';
  attempt_count: number;
  started_at: string;
  last_updated_at: string;
  total_duration_seconds: number;
  latest_attempt: ParsedPaymentAttempt | null;
  attempts: ParsedPaymentAttempt[];
}

export interface PaymentAttemptsResponse {
  summary: {
    total: number;
    paid: number;
    failed: number;
    pending: number;
    abandoned: number;
    avg_paid_duration_seconds: number;
  };
  groups: PaymentAttemptGroup[];
}

const ABANDONED_AFTER_SECONDS = 15 * 60;

export function buildFriendlyPaymentReasonAr(params: {
  status: 'paid' | 'failed' | 'pending' | 'abandoned';
  hasWebhook: boolean;
  txnResponseCode: string | null;
  gatewayMessage: string | null;
  httpStatusCode: number | null;
  errorCause: string | null;
  walletIssuer: string | null;
  issuerBank: string | null;
  integrationId: string | null;
}): string {
  const msg = String(params.gatewayMessage || '').trim();
  const msgLower = msg.toLowerCase();
  const code = String(params.txnResponseCode || '').trim();

  if (params.status === 'paid') {
    if (msgLower.includes('completed successfully') || msgLower.includes('approved') || code === '200' || code === 'APPROVED') {
      return 'تم سداد المبلغ وتأكيده من Paymob وتوثيق توقيع الأمان (HMAC) بنجاح.';
    }
    return msg ? `تم تأكيد الدفع بنجاح (${msg}).` : 'تم تأكيد الدفع الإلكتروني من Paymob بنجاح.';
  }

  if (params.status === 'abandoned') {
    return 'العميل فُتح له رابط الدفع في Paymob لكنه خرج أو أغلق الصفحة دون إتمام الدفع (لم يصل إشعار عملية من Paymob).';
  }

  if (params.status === 'pending') {
    return params.hasWebhook
      ? 'العملية قيد التأكيد من البنك أو شركة المحفظة (في انتظار إدخال الـ OTP أو تأكيد الرصيد).'
      : 'العميل حالياً في صفحة الدفع ولم ينتهِ بعد من إدخال البيانات أو التأكيد.';
  }

  // Detailed failure reasons in clear Egyptian Arabic
  if (params.httpStatusCode === 401 || msgLower.includes('invalid credentials')) {
    return `خطأ تفعيل من طرف Paymob / البنك المستقبِل (HTTP 401 Invalid credentials) على Integration ID ${params.integrationId || '—'}. العملية لم تصل لبنك العميل أصلاً — راجع دعم Paymob لتصحيح بيانات الـ Acquirer/MPGS.`;
  }
  if (code === '1056' || msg.includes('الرقم السري')) {
    return 'العميل أدخل الرقم السري (PIN) للمحفظة الإلكترونية خطأ.';
  }
  if (code === '583' || msgLower.includes('limits issues')) {
    return 'مشكلة حدود عملية في المحفظة (Limits Issues): غالباً المبلغ أقل من الحد الأدنى المسموح (5 ج.م في Vodafone Cash) أو المحفظة/الحساب وصل للحد اليومي أو الشهري.';
  }
  if (code === '604' || msgLower.includes('minimum')) {
    return 'المبلغ أقل من الحد الأدنى المسموح في بوابة الدفع.';
  }
  if (msgLower.includes('insufficient') || msg.includes('رصيد')) {
    return 'رصيد كارت أو محفظة العميل غير كافٍ لإتمام العملية.';
  }
  if (msgLower.includes('expired')) {
    return 'البطاقة البنكية منتهية الصلاحية أو انتهت مهلة الجلسة.';
  }
  if (msgLower.includes('cancel') || msgLower.includes('aborted')) {
    return 'العميل ألغى العملية أو خرج من صفحة التحقق البنكي (3DS).';
  }
  if (msgLower.includes('do not honour') || msgLower.includes('declined') || msgLower.includes('rejected')) {
    return `بنك العميل (${params.issuerBank || 'البنك المُصدر'}) رفض العملية — غالباً الكارت غير مفعل للشراء أونلاين أو به حد صرف.`;
  }
  if (msgLower.includes('authentication') || msgLower.includes('3d')) {
    return 'فشل التحقق البنكي (3D Secure / رمز الأمان OTP).';
  }
  if (msg) {
    return `فشل الدفع — رد البوابة: ${msg}${code ? ` (كود ${code})` : ''}`;
  }
  if (!params.hasWebhook) {
    return 'تعذّر إنشاء أو إكمال جلسة الدفع لدى Paymob قبل إرسال البيانات.';
  }
  return 'فشلت عملية الدفع في بوابة Paymob بدون رسالة تفصيلية.';
}

export function parsePaymentTransactionRow(row: any, nowMs = Date.now()): ParsedPaymentAttempt {
  const rp = typeof row?.raw_payload === 'string'
    ? (() => { try { return JSON.parse(row.raw_payload); } catch { return {}; } })()
    : (row?.raw_payload && typeof row.raw_payload === 'object' ? row.raw_payload : {});
  const obj = rp?.obj && typeof rp.obj === 'object' ? rp.obj : {};
  const data = obj?.data && typeof obj.data === 'object' ? obj.data : {};
  const hasWebhook = Boolean(rp?.type || obj?.id);

  const createdMs = row?.created_at ? new Date(row.created_at).getTime() : nowMs;
  const updatedMs = row?.updated_at ? new Date(row.updated_at).getTime() : createdMs;
  const rawStatus = String(row?.status || 'pending').toLowerCase();

  let effectiveStatus: 'paid' | 'failed' | 'pending' | 'abandoned' = 'pending';
  if (rawStatus === 'paid') effectiveStatus = 'paid';
  else if (rawStatus === 'failed') effectiveStatus = 'failed';
  else if (!hasWebhook && (nowMs - createdMs) / 1000 >= ABANDONED_AFTER_SECONDS) effectiveStatus = 'abandoned';
  else effectiveStatus = 'pending';

  const durationSeconds = effectiveStatus === 'pending' && !hasWebhook
    ? Math.max(0, Math.round((nowMs - createdMs) / 1000))
    : Math.max(0, Math.round((updatedMs - createdMs) / 1000));

  const rawPan = obj?.source_data?.pan;
  const sourceLast4 = rawPan ? String(rawPan).replace(/\D/g, '').slice(-4) || null : null;
  const integrationId =
    obj?.integration_id !== undefined && obj?.integration_id !== null
      ? String(obj.integration_id)
      : data?.gateway_integration_pk !== undefined && data?.gateway_integration_pk !== null
        ? String(data.gateway_integration_pk)
        : Array.isArray(rp?.payment_methods) && rp.payment_methods[0]?.integration_id
          ? String(rp.payment_methods[0].integration_id)
          : null;

  const txnResponseCode = data?.txn_response_code !== undefined && data?.txn_response_code !== null && String(data.txn_response_code).trim() !== ''
    ? String(data.txn_response_code).trim()
    : null;
  const acqResponseCode = data?.acq_response_code !== undefined && data?.acq_response_code !== null && String(data.acq_response_code).trim() !== ''
    ? String(data.acq_response_code).trim()
    : null;
  const rawHttpStatus = data?.status_code;
  const httpStatusCode = rawHttpStatus !== undefined && rawHttpStatus !== null && String(rawHttpStatus).trim() !== '' && Number.isFinite(Number(rawHttpStatus))
    ? Number(rawHttpStatus)
    : null;
  const errorCause = data?.json?.error?.cause ? String(data.json.error.cause).trim() : null;
  const gatewayMessage = data?.message
    ? String(data.message).trim()
    : data?.json?.error?.explanation
      ? String(data.json.error.explanation).trim()
      : rp?.error
        ? String(rp.error).trim()
        : null;
  const walletIssuer = data?.wallet_issuer ? String(data.wallet_issuer) : null;
  const issuerBank = rp?.issuer_bank ? String(rp.issuer_bank) : null;

  const friendlyReasonAr = buildFriendlyPaymentReasonAr({
    status: effectiveStatus,
    hasWebhook,
    txnResponseCode,
    gatewayMessage,
    httpStatusCode,
    errorCause,
    walletIssuer,
    issuerBank,
    integrationId
  });

  return {
    id: String(row?.id || ''),
    order_number: String(row?.order_number || ''),
    provider: String(row?.provider || 'paymob'),
    payment_method: String(row?.payment_method || ''),
    amount: Number(row?.amount || 0),
    currency: String(obj?.currency || row?.currency || 'EGP'),
    raw_status: rawStatus,
    effective_status: effectiveStatus,
    intention_order_id: row?.intention_order_id ? String(row.intention_order_id) : (obj?.order?.id ? String(obj.order.id) : null),
    gateway_txn_id: row?.gateway_txn_id ? String(row.gateway_txn_id) : (obj?.id ? String(obj.id) : null),
    integration_id: integrationId,
    has_webhook: hasWebhook,
    is_3d_secure: typeof obj?.is_3d_secure === 'boolean' ? obj.is_3d_secure : null,
    source_type: obj?.source_data?.type ? String(obj.source_data.type) : null,
    source_sub_type: obj?.source_data?.sub_type ? String(obj.source_data.sub_type) : null,
    source_last4: sourceLast4,
    wallet_issuer: walletIssuer,
    issuer_bank: issuerBank,
    txn_response_code: txnResponseCode,
    acq_response_code: acqResponseCode,
    http_status_code: httpStatusCode,
    error_cause: errorCause,
    gateway_message: gatewayMessage,
    friendly_reason_ar: friendlyReasonAr,
    created_at: new Date(createdMs).toISOString(),
    updated_at: new Date(updatedMs).toISOString(),
    duration_seconds: durationSeconds
  };
}

function extractItemsSummary(rawItems: any): Array<{ name: string; quantity: number; price: number }> {
  const arr = Array.isArray(rawItems) ? rawItems : [];
  return arr.slice(0, 20).map((it: any) => ({
    name: String(it?.product?.name_ar || it?.product?.name_en || it?.name || 'منتج'),
    quantity: Number(it?.quantity || 1),
    price: Number(it?.product?.price || it?.price || 0)
  }));
}

export async function getAdminPaymentAttempts(
  sql: any,
  params?: { status?: string; search?: string; limit?: number }
): Promise<PaymentAttemptsResponse> {
  const nowMs = Date.now();
  const limit = Math.max(20, Math.min(300, Number(params?.limit) || 150));
  const filterStatus = String(params?.status || 'all').trim().toLowerCase();
  const searchLower = String(params?.search || '').trim().toLowerCase();

  const [txRows, pcRows, ordRows] = await Promise.all([
    sql.query(
      `SELECT id, order_id, order_number, provider, payment_method, amount, currency, status,
              intention_order_id, gateway_txn_id, raw_payload, created_at, updated_at
       FROM payment_transactions
       ORDER BY created_at DESC
       LIMIT $1`,
      [limit]
    ).catch(() => []),
    sql.query(
      `SELECT id, order_id, order_number, customer_phone, customer_email, payment_method,
              payment_scope, deposit_amount, total, order_payload, status, gateway_txn_id,
              created_at, updated_at, completed_at
       FROM pending_checkouts
       ORDER BY created_at DESC
       LIMIT $1`,
      [limit]
    ).catch(() => []),
    sql.query(
      `SELECT id, order_number, customer_name, customer_phone, customer_email, governorate, address,
              notes, items, total, payment_method, payment_status, payment_reference, status,
              created_at, updated_at
       FROM orders
       WHERE payment_method IN ('credit_card', 'card', 'vodafone_cash', 'wallet')
          OR upper(order_number) IN (SELECT upper(order_number) FROM payment_transactions)
       ORDER BY created_at DESC
       LIMIT $1`,
      [limit]
    ).catch(() => [])
  ]);

  const txByOrder = new Map<string, ParsedPaymentAttempt[]>();
  for (const r of Array.isArray(txRows) ? txRows : []) {
    const parsed = parsePaymentTransactionRow(r, nowMs);
    const key = parsed.order_number.toUpperCase();
    if (!key) continue;
    const list = txByOrder.get(key) || [];
    list.push(parsed);
    txByOrder.set(key, list);
  }

  const ordByKey = new Map<string, any>();
  for (const o of Array.isArray(ordRows) ? ordRows : []) {
    const key = String(o?.order_number || '').toUpperCase();
    if (key) ordByKey.set(key, o);
  }

  const pcByKey = new Map<string, any>();
  for (const pc of Array.isArray(pcRows) ? pcRows : []) {
    const key = String(pc?.order_number || '').toUpperCase();
    if (key) pcByKey.set(key, pc);
  }

  const allKeys = new Set<string>([
    ...txByOrder.keys(),
    ...pcByKey.keys(),
    ...Array.from(ordByKey.keys()).filter(k => txByOrder.has(k) || pcByKey.has(k))
  ]);

  const allGroups: PaymentAttemptGroup[] = [];
  for (const key of allKeys) {
    const ord = ordByKey.get(key);
    const pc = pcByKey.get(key);
    const attempts = (txByOrder.get(key) || []).sort((a, b) => Date.parse(b.created_at) - Date.parse(a.created_at));
    const latest = attempts[0] || null;
    const earliest = attempts.length ? attempts[attempts.length - 1] : null;

    let snap: any = null;
    if (pc?.order_payload) {
      snap = typeof pc.order_payload === 'string'
        ? (() => { try { return JSON.parse(pc.order_payload); } catch { return null; } })()
        : pc.order_payload;
    }

    let deliveryNotes: any = null;
    if (typeof ord?.notes === 'string') {
      try {
        const parsedNotes = JSON.parse(ord.notes);
        if (parsedNotes?.__joeDelivery === 1 && parsedNotes?.delivery) deliveryNotes = parsedNotes.delivery;
      } catch {}
    }

    const paymentScope: 'deposit' | 'full' =
      pc?.payment_scope === 'deposit' || deliveryNotes?.payment_scope === 'deposit'
        ? 'deposit'
        : 'full';
    const orderTotal = Number(ord?.total ?? pc?.total ?? snap?.total ?? latest?.amount ?? 0);
    const depositAmount = Number(
      pc?.deposit_amount ?? deliveryNotes?.deposit_amount ?? (paymentScope === 'full' ? orderTotal : latest?.amount ?? 0)
    );

    const paidInOrder = Boolean(ord && ['paid', 'deposit_paid', 'verified'].includes(ord.payment_status));
    let overallStatus: 'paid' | 'failed' | 'pending' | 'abandoned' = 'pending';
    if (paidInOrder || pc?.status === 'paid' || attempts.some(a => a.effective_status === 'paid')) {
      overallStatus = 'paid';
    } else if (latest) {
      overallStatus = latest.effective_status;
    } else if (pc?.status === 'failed') {
      overallStatus = 'failed';
    } else if (pc?.created_at && (nowMs - new Date(pc.created_at).getTime()) / 1000 >= ABANDONED_AFTER_SECONDS) {
      overallStatus = 'abandoned';
    }

    const startedAt = earliest?.created_at || (pc?.created_at ? new Date(pc.created_at).toISOString() : ord?.created_at ? new Date(ord.created_at).toISOString() : new Date(nowMs).toISOString());
    const lastUpdatedAt = latest?.updated_at || (pc?.updated_at ? new Date(pc.updated_at).toISOString() : ord?.updated_at ? new Date(ord.updated_at).toISOString() : startedAt);
    const totalDurationSeconds = overallStatus === 'pending' && !latest?.has_webhook
      ? Math.max(0, Math.round((nowMs - Date.parse(startedAt)) / 1000))
      : Math.max(0, Math.round((Date.parse(lastUpdatedAt) - Date.parse(startedAt)) / 1000));

    allGroups.push({
      order_number: String(ord?.order_number || pc?.order_number || latest?.order_number || key),
      in_orders: Boolean(ord),
      source: ord ? 'orders' : pc ? 'pending_checkouts' : 'orphan',
      customer_name: String(ord?.customer_name || snap?.customer_name || 'غير مسجل'),
      customer_phone: String(ord?.customer_phone || pc?.customer_phone || snap?.customer_phone || ''),
      customer_email: ord?.customer_email || pc?.customer_email || snap?.customer_email || null,
      governorate: String(ord?.governorate || snap?.governorate || ''),
      city: String(deliveryNotes?.city || snap?.city || ''),
      address_details: String(deliveryNotes?.address_details || snap?.address_details || ord?.address || ''),
      items: extractItemsSummary(ord?.items || snap?.items),
      order_total: orderTotal,
      deposit_amount: depositAmount,
      payment_scope: paymentScope,
      payment_method: String(latest?.payment_method || ord?.payment_method || pc?.payment_method || ''),
      order_status: String(ord?.status || (overallStatus === 'paid' ? 'confirmed' : overallStatus)),
      payment_status: String(ord?.payment_status || (overallStatus === 'paid' ? (paymentScope === 'deposit' ? 'deposit_paid' : 'paid') : overallStatus)),
      overall_status: overallStatus,
      attempt_count: attempts.length || (pc ? 1 : 0),
      started_at: startedAt,
      last_updated_at: lastUpdatedAt,
      total_duration_seconds: totalDurationSeconds,
      latest_attempt: latest,
      attempts
    });
  }

  allGroups.sort((a, b) => Date.parse(b.started_at) - Date.parse(a.started_at));

  const paidDurations = allGroups
    .filter(g => g.overall_status === 'paid' && g.total_duration_seconds > 0)
    .map(g => g.total_duration_seconds);

  const summary = {
    total: allGroups.length,
    paid: allGroups.filter(g => g.overall_status === 'paid').length,
    failed: allGroups.filter(g => g.overall_status === 'failed').length,
    pending: allGroups.filter(g => g.overall_status === 'pending').length,
    abandoned: allGroups.filter(g => g.overall_status === 'abandoned').length,
    avg_paid_duration_seconds: paidDurations.length
      ? Math.round(paidDurations.reduce((s, v) => s + v, 0) / paidDurations.length)
      : 0
  };

  const filtered = allGroups.filter(g => {
    if (filterStatus !== 'all' && g.overall_status !== filterStatus) return false;
    if (!searchLower) return true;
    return (
      g.order_number.toLowerCase().includes(searchLower) ||
      g.customer_name.toLowerCase().includes(searchLower) ||
      g.customer_phone.toLowerCase().includes(searchLower) ||
      (g.latest_attempt?.gateway_txn_id || '').toLowerCase().includes(searchLower) ||
      (g.latest_attempt?.intention_order_id || '').toLowerCase().includes(searchLower)
    );
  });

  return { summary, groups: filtered };
}
