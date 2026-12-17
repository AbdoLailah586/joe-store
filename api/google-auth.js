import { neon } from '@neondatabase/serverless';
import { randomBytes } from 'node:crypto';
import { DEFAULT_GOOGLE_CLIENT_ID, verifyGoogleCredential } from '../lib/googleCredential.js';
import { issueSession, sameOrigin, applyCors } from '../lib/session.js';
import { publicUser } from '../lib/access.js';
import { checkRateLimit, extractClientIp } from '../lib/rateLimit.js';
import { stripUnsafeKeys } from '../lib/security.js';
import { grantWelcomeBonusPoints } from '../lib/points.js';

export default async function handler(req, res) {
  res.setHeader('Cache-Control', 'no-store');
  applyCors(req, res, 'POST, OPTIONS');

  if (req.method === 'OPTIONS') {
    return res.status(200).end();
  }

  if (req.method !== 'POST') {
    return res.status(405).json({ success: false, error: 'Method Not Allowed' });
  }

  try {
    if (!sameOrigin(req)) return res.status(403).json({success:false,error:'مصدر الطلب غير مسموح.'});
    const sql = neon(process.env.DATABASE_URL || process.env.VITE_DATABASE_URL || '');
    const ip = extractClientIp(req);
    const gate = await checkRateLimit(sql, { key: `google-auth:${ip}`, maxHits: 20, windowSeconds: 900, blockSeconds: 900 });
    if (!gate.allowed) {
      return res.status(429).json({ success: false, error: 'محاولات دخول كثيرة. انتظر قليلاً ثم أعد المحاولة.' });
    }
    const rawBody = typeof req.body === 'string' ? JSON.parse(req.body) : req.body;
    const body = stripUnsafeKeys(rawBody || {});
    const audience = process.env.GOOGLE_CLIENT_ID || process.env.VITE_GOOGLE_CLIENT_ID || DEFAULT_GOOGLE_CLIENT_ID;
    let identity;
    try {
      identity = await verifyGoogleCredential(body?.credential, audience);
    } catch {
      return res.status(401).json({ success: false, error: 'تعذّر التحقق من حساب Google. حدّثي الصفحة وأعيدي تسجيل الدخول.' });
    }
    const { name, email, avatar, googleId } = identity;

    const cleanEmail = email.trim().toLowerCase();
    const userId = googleId ? `usr-google-${googleId}` : `usr-${Date.now()}-${randomBytes(4).toString('hex')}`;

    const userRows = await sql`
      INSERT INTO users (id, name, email, avatar, phone, role, provider, email_verified)
      VALUES (
        ${userId}, 
        ${name || 'عميل Google'}, 
        ${cleanEmail}, 
        ${avatar || ''}, 
        ${''},
        'customer', 
        'google', 
        true
      )
      ON CONFLICT (email) DO UPDATE SET
        name = COALESCE(EXCLUDED.name, users.name),
        avatar = COALESCE(EXCLUDED.avatar, users.avatar),
        email_verified = true,
        updated_at = NOW()
      RETURNING id, name, email, phone, avatar, role, provider, email_verified, addresses, created_at, admin_permissions, totp_enabled, (xmax = 0) AS is_new_user;
    `;

    const user = userRows[0];
    if (user?.is_new_user) {
      await grantWelcomeBonusPoints(sql, user.id).catch(() => {});
    }
    await issueSession(req,res,user.id,sql,!user.totp_enabled);
    if(user.totp_enabled) return res.status(200).json({success:false,requiresTotp:true,code:'TOTP_REQUIRED',error:'أدخل كود تطبيق المصادقة لإكمال الدخول.'});

    return res.status(200).json({
      success: true,
      user: { ...publicUser(user),
        id: user.id,
        name: user.name,
        email: user.email,
        phone: user.phone,
        avatar: user.avatar,
        role: user.role,
        provider: user.provider,
        email_verified: user.email_verified,
        addresses: Array.isArray(user.addresses) ? user.addresses : [],
        created_at: user.created_at
      }
    });

  } catch (err) {
    console.error('[google-auth] Could not save verified Google user:', err?.code || 'server_error');
    return res.status(500).json({ success: false, error: 'حدث خطأ في الخادم أثناء تسجيل الدخول بحساب Google.' });
  }
}
