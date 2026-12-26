import { neon } from '@neondatabase/serverless';
import { randomBytes, timingSafeEqual } from 'node:crypto';
import { issueSession, sameOrigin, passwordHash, applyCors } from '../lib/session.js';
import { publicUser } from '../lib/access.js';
import { checkRateLimit, extractClientIp } from '../lib/rateLimit.js';
import { isValidEmailAddress, stripUnsafeKeys } from '../lib/security.js';
import { grantWelcomeBonusPoints } from '../lib/points.js';


export default async function handler(req, res, deps) {
  const DB_URL = process.env.DATABASE_URL || process.env.VITE_DATABASE_URL || '';
  applyCors(req, res, 'POST, OPTIONS');
  if (req.method === 'OPTIONS') {
    return res.status(200).end();
  }

  if (req.method !== 'POST') {
    return res.status(405).json({ success: false, error: 'Method Not Allowed' });
  }

  try {
    if (!sameOrigin(req)) return res.status(403).json({success:false,error:'مصدر الطلب غير مسموح.'});
    const rawBody = typeof req.body === 'string' ? JSON.parse(req.body) : req.body;
    const body = stripUnsafeKeys(rawBody || {});
    const { email, code, name, phone, password, marketing_opt_in, ai_training_opt_in, parental_consent } = body || {};

    if (!isValidEmailAddress(email) || !code) {
      return res.status(400).json({ success: false, error: 'البريد الإلكتروني وكود التأكيد مطلوبان.' });
    }

    const cleanEmail = email.trim().toLowerCase();
    const cleanCode = String(code).trim();
    if (!/^\d{6}$/.test(cleanCode)) {
      return res.status(400).json({ success: false, error: 'كود التأكيد يجب أن يتكون من 6 أرقام.' });
    }
    if (password !== undefined && password !== null && String(password).length > 0) {
      const pwStr = String(password);
      if (pwStr.length < 8 || pwStr.length > 512 || !/[A-Za-z\u0600-\u06FF]/.test(pwStr) || !/\d/.test(pwStr)) {
        return res.status(400).json({ success: false, error: 'كلمة المرور يجب أن تتكون من 8 أحرف على الأقل وتحتوي على حروف وأرقام.' });
      }
    }

    const sql = deps?.sql || neon(DB_URL);
    const ip = extractClientIp(req);
    if (ip && ip !== 'unknown') {
      const gate = await checkRateLimit(sql, { key: `verify-otp-ip:${ip}`, maxHits: 20, windowSeconds: 900, blockSeconds: 900 });
      if (!gate.allowed) {
        return res.status(429).json({ success: false, error: 'محاولات تحقق كثيرة. انتظر قليلاً ثم حاول مجدداً.' });
      }
    }

    // 1. Look up verification code in Neon PostgreSQL
    const rows = await sql`
      UPDATE email_verifications SET attempts=attempts+1
      WHERE id=(SELECT id FROM email_verifications WHERE email=${cleanEmail} AND verified=false AND expires_at>NOW() ORDER BY id DESC LIMIT 1)
        AND attempts<8
      RETURNING id,code,expires_at,verified
    `;

    const expectedCode = String(rows?.[0]?.code || '').trim();
    const codeMatch =
      expectedCode.length === cleanCode.length &&
      /^\d{6}$/.test(expectedCode) &&
      timingSafeEqual(Buffer.from(expectedCode, 'utf8'), Buffer.from(cleanCode, 'utf8'));
    if (!rows || rows.length === 0 || !codeMatch) {
      return res.status(400).json({
        success: false,
        error: 'كود التأكيد غير صحيح أو انتهت صلاحيته (صلاحية الكود 10 دقائق).'
      });
    }

    const verificationRecord = rows[0];

    // 2. Mark verification code as used
    const consumed = await sql`
      UPDATE email_verifications
      SET verified = true
      WHERE id = ${verificationRecord.id} AND verified=false
      RETURNING id
    `;
    if (!consumed[0]) return res.status(400).json({success:false,error:'تم استخدام الكود بالفعل. اطلب كودًا جديدًا.'});

    // 3. Upsert user in Neon PostgreSQL users table
    const userId = `usr-${Date.now()}-${randomBytes(4).toString('hex')}`;
    const defaultRole = cleanEmail === 'abdolailah586@gmail.com' ? 'admin' : 'customer';

    const marketingOptIn = Boolean(marketing_opt_in);
    const aiOptIn = Boolean(ai_training_opt_in);
    const parentalAt = parental_consent ? new Date().toISOString() : null;
    const cleanName = typeof name === 'string' ? name.replace(/[\r\n]/g, ' ').trim().slice(0, 150) : '';
    const newPasswordHash = password ? passwordHash(password) : '';

    const userRows = await sql`
      INSERT INTO users (id, name, email, phone, password_hash, role, provider, email_verified, marketing_opt_in, ai_training_opt_in, parental_consent_at)
      VALUES (
        ${userId}, 
        ${cleanName || 'عميل جو ستور'}, 
        ${cleanEmail}, 
        ${phone || ''}, 
        ${newPasswordHash},
        ${defaultRole}, 
        'email', 
        true,
        ${marketingOptIn},
        ${aiOptIn},
        ${parentalAt}
      )
      ON CONFLICT (email) DO UPDATE SET
        name = CASE WHEN ${cleanName} <> '' THEN ${cleanName} ELSE users.name END,
        phone = COALESCE(NULLIF(EXCLUDED.phone, ''), users.phone),
        password_hash = COALESCE(NULLIF(EXCLUDED.password_hash, ''), users.password_hash),
        marketing_opt_in = EXCLUDED.marketing_opt_in,
        ai_training_opt_in = EXCLUDED.ai_training_opt_in,
        parental_consent_at = COALESCE(EXCLUDED.parental_consent_at, users.parental_consent_at),
        email_verified = true,
        updated_at = NOW()
      RETURNING id, name, email, phone, role, provider, email_verified, addresses, created_at, admin_permissions, totp_enabled, marketing_opt_in, ai_training_opt_in, parental_consent_at, (xmax = 0) AS is_new_user;
    `;

    const user = userRows[0];
    if (user?.is_new_user) {
      await grantWelcomeBonusPoints(sql, user.id).catch(() => {});
    }
    // Setting or overwriting password via OTP must revoke all existing device sessions.
    if (newPasswordHash && user && !user.is_new_user) {
      await sql`DELETE FROM app_sessions WHERE user_id = ${user.id}`;
    }
    await issueSession(req,res,user.id,sql,!user.totp_enabled);
    if(user.totp_enabled) return res.status(200).json({success:false,requiresTotp:true,code:'TOTP_REQUIRED',error:'أدخل كود تطبيق المصادقة لإكمال الدخول.'});

    return res.status(200).json({
      success: true,
      message: 'تم التحقق من البريد الإلكتروني وتفعيل الحساب بنجاح!',
      user: { ...publicUser(user),
        id: user.id,
        name: user.name,
        email: user.email,
        phone: user.phone,
        role: user.role,
        provider: user.provider,
        email_verified: user.email_verified,
        addresses: Array.isArray(user.addresses) ? user.addresses : [],
        created_at: user.created_at
      }
    });

  } catch (err) {
    console.error('[verify-otp Error]', err);
    return res.status(500).json({ success: false, error: 'حدث خطأ في الخادم أثناء التحقق من الكود.' });
  }
}
