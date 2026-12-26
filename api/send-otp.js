import { neon } from '@neondatabase/serverless';
import { currentUser, sameOrigin, applyCors } from '../lib/session.js';
import { canAccessSection } from '../lib/access.js';
import { checkRateLimit, extractClientIp } from '../lib/rateLimit.js';
import { escapeHtml, isValidEmailAddress, sanitizeHexColor, stripUnsafeKeys } from '../lib/security.js';
import nodemailer from 'nodemailer';
import { randomInt } from 'node:crypto';


// Provider Credentials
const SMTP_USER = process.env.SMTP_USER ? process.env.SMTP_USER.trim() : '';
const SMTP_PASS = process.env.SMTP_PASS ? process.env.SMTP_PASS.replace(/\s+/g, '') : '';
const SMTP_HOST = process.env.SMTP_HOST || 'smtp.gmail.com';
const SMTP_PORT = parseInt(process.env.SMTP_PORT || '465', 10);
const SMTP_SECURE = process.env.SMTP_SECURE !== 'false';

const BREVO_API_KEY = process.env.BREVO_API_KEY || '';
const BREVO_SENDER_EMAIL = process.env.BREVO_SENDER_EMAIL || SMTP_USER || 'abdolailah586@gmail.com';
const BREVO_SENDER_NAME = process.env.BREVO_SENDER_NAME || 'JOE Store';

const RESEND_API_KEY = process.env.RESEND_API_KEY || '';
const FROM_EMAIL = process.env.VITE_EMAIL_FROM || process.env.RESEND_FROM || 'JOE Store <onboarding@resend.dev>';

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
    const rawBody = typeof req.body === 'string' ? JSON.parse(req.body) : req.body;
    const body = stripUnsafeKeys(rawBody || {});
    const { email, name = 'عميلنا العزيز', customTemplate } = body || {};
    if (!sameOrigin(req)) return res.status(403).json({success:false,error:'الطلب يجب أن يأتي من المتجر نفسه.'});
    if (customTemplate && !canAccessSection(await currentUser(req),'emails')) return res.status(403).json({success:false,error:'تجربة القوالب تحتاج صلاحية رسائل البريد.'});

    if (!isValidEmailAddress(email)) {
      return res.status(400).json({ success: false, error: 'يرجى إدخال بريد إلكتروني صالح.' });
    }

    const cleanEmail = email.trim().toLowerCase();
    const safeRecipientName = String(name || 'عميلنا العزيز').replace(/[\r\n]/g, ' ').trim().slice(0, 120) || 'عميلنا العزيز';

    // 1. Generate secure 6-digit numeric OTP
    const otpCode = randomInt(100000, 1000000).toString();

    // 2. Save in Neon PostgreSQL with 10 minutes expiry
    let templateConfig = customTemplate || {};

    if (!DB_URL && !deps?.sql) {
      return res.status(500).json({
        success: false,
        error: 'إعدادات قاعدة البيانات (DATABASE_URL) غير متوفرة على السيرفر.'
      });
    }

    try {
      const sql = deps?.sql || neon(DB_URL);
      const ip = extractClientIp(req);
      if (ip && ip !== 'unknown') {
        const ipGate = await checkRateLimit(sql, { key: `send-otp-ip:${ip}`, maxHits: 15, windowSeconds: 3600, blockSeconds: 3600 });
        if (!ipGate.allowed) {
          return res.status(429).json({ success: false, error: 'تم إرسال طلبات تحقق كثيرة من هذا الجهاز. انتظر قليلًا ثم حاول مجدداً.' });
        }
      }
      const recent = await sql`SELECT COUNT(*)::int AS count FROM email_verifications WHERE email=${cleanEmail} AND created_at>NOW()-INTERVAL '1 hour'`;
      if (recent[0]?.count >= 5) return res.status(429).json({success:false,error:'تم طلب أكواد كثيرة لهذا البريد. انتظر قليلًا قبل المحاولة مجددًا.'});
      await sql`
        INSERT INTO email_verifications (email, code, expires_at)
        VALUES (${cleanEmail}, ${otpCode}, NOW() + INTERVAL '10 minutes')
      `;

      if (!customTemplate) {
        try {
          const settingsRows = await sql`SELECT * FROM store_settings WHERE id = 'main' LIMIT 1;`;
          if (settingsRows && settingsRows.length > 0) {
            const raw = settingsRows[0];
            templateConfig = (typeof raw.settings === 'object' && raw.settings !== null)
              ? { ...raw.settings, ...raw }
              : (raw || {});
          }
        } catch (_) {}
      }
    } catch (dbErr) {
      console.error('[send-otp DB Error]', dbErr);
      return res.status(500).json({
        success: false,
        error: 'تعذر الاتصال بقاعدة البيانات لحفظ كود التحقق. يرجى التأكد من ضبط DATABASE_URL في لوحة التحكم.'
      });
    }

    // 3. Resolve dynamic template values (escaped to neutralize HTML/phishing injection in emails)
    const headerTitle = String(templateConfig.email_header_title || templateConfig.store_name_ar || 'JOE Store | متجر جو ستور').replace(/[\r\n"]/g, ' ').trim().slice(0, 140);
    const headerSubtitle = String(templateConfig.email_header_subtitle || 'وجهتك الموثوقة للهواتف والإكسسوارات الأصلية - المنصورة').slice(0, 200);
    const welcomeMsg = String(templateConfig.email_welcome_msg || 'سعداء بانضمامك إلى عائلة جو ستور. لإتمام إنشاء حسابك والتحقق من بريدك الإلكتروني، يرجى استخدام رمز الأمان التالي:').slice(0, 600);
    const supportPhone = String(templateConfig.email_support_phone || templateConfig.store_phone || '01554826209').slice(0, 40);
    const storeAddress = String(templateConfig.email_store_address || templateConfig.store_address_ar || 'المنصورة – شارع الإمام محمد عبده – ناصية آمون').slice(0, 200);
    const securityNote = String(templateConfig.email_security_note || 'هذا الرمز صالح للاستخدام خلال 10 دقائق فقط. حفاظاً على أمانك، لا تشارك هذا الرمز مع أي شخص.').slice(0, 300);
    const accentColor = sanitizeHexColor(templateConfig.email_accent_color, '#F59E0B');
    const subject = String(templateConfig.email_subject_template || `رمز تأكيد حسابك في متجر جو ستور ⚡ (كود: {code})`).replace(/[\r\n]/g, ' ').replace('{code}', otpCode);

    const escTitle = escapeHtml(headerTitle);
    const escSubtitle = escapeHtml(headerSubtitle);
    const escName = escapeHtml(safeRecipientName);
    const escWelcome = escapeHtml(welcomeMsg);
    const escNote = escapeHtml(securityNote);
    const escAddr = escapeHtml(storeAddress);
    const escPhone = escapeHtml(supportPhone);

    // 4. Prepare High-Deliverability HTML Email Template (all fields escaped via escapeHtml, sanitizeHexColor, or 6-digit randomInt OTP)
    const emailHtml = [
      '<!DOCTYPE html>',
      '<html lang="ar" dir="rtl">',
      '<head>',
      '  <meta charset="utf-8">',
      '  <meta name="viewport" content="width=device-width, initial-scale=1.0">',
      // nosemgrep: javascript.express.security.injection.raw-html-format.raw-html-format
      `  <title>${escTitle}</title>`,
      '</head>',
      '<body style="margin: 0; padding: 0; background-color: #080C14; font-family: \'Segoe UI\', Tahoma, Geneva, Verdana, sans-serif; color: #ffffff;">',
      '  <table role="presentation" width="100%" cellspacing="0" cellpadding="0" style="background-color: #080C14; padding: 40px 10px;">',
      '    <tr>',
      '      <td align="center">',
      '        <table role="presentation" width="100%" style="max-width: 540px; background-color: #0F1626; border-radius: 24px; border: 1px solid rgba(245, 158, 11, 0.35); overflow: hidden; box-shadow: 0 20px 40px rgba(0,0,0,0.6);" cellspacing="0" cellpadding="0">',
      '          <!-- Header -->',
      '          <tr>',
      '            <td align="center" style="padding: 35px 25px 20px; background: linear-gradient(180deg, rgba(245, 158, 11, 0.12) 0%, rgba(15, 22, 38, 0) 100%);">',
      // nosemgrep: javascript.express.security.injection.raw-html-format.raw-html-format
      `              <h1 style="margin: 0; font-size: 26px; font-weight: 900; color: ${accentColor}; letter-spacing: 0.5px;">${escTitle}</h1>`,
      // nosemgrep: javascript.express.security.injection.raw-html-format.raw-html-format
      `              <p style="margin: 6px 0 0; font-size: 13px; color: #94A3B8;">${escSubtitle}</p>`,
      '            </td>',
      '          </tr>',
      '          <!-- Content -->',
      '          <tr>',
      '            <td style="padding: 20px 35px;">',
      '              <div style="background-color: rgba(255, 255, 255, 0.03); border: 1px solid rgba(255, 255, 255, 0.07); border-radius: 18px; padding: 25px; text-align: center;">',
      // nosemgrep: javascript.express.security.injection.raw-html-format.raw-html-format
      `                <h2 style="margin: 0 0 12px; font-size: 18px; color: #FFFFFF; font-weight: 700;">مرحباً ${escName} 👋</h2>`,
      '                <p style="margin: 0 0 20px; font-size: 14px; color: #CBD5E1; line-height: 1.7;">',
      // nosemgrep: javascript.express.security.injection.raw-html-format.raw-html-format
      `                  ${escWelcome}`,
      '                </p>',
      '                <!-- OTP Code Box -->',
      // nosemgrep: javascript.express.security.injection.raw-html-format.raw-html-format
      `                <div style="background: linear-gradient(135deg, rgba(245, 158, 11, 0.15) 0%, rgba(217, 119, 6, 0.05) 100%); border: 2px dashed ${accentColor}; border-radius: 14px; padding: 18px; margin: 25px 0;">`,
      // nosemgrep: javascript.express.security.injection.raw-html-format.raw-html-format
      `                  <span style="display: block; font-size: 11px; text-transform: uppercase; color: ${accentColor}; font-weight: 700; letter-spacing: 1px; margin-bottom: 6px;">رمز التحقق المعتمد (OTP)</span>`,
      // nosemgrep: javascript.express.security.injection.raw-html-format.raw-html-format
      `                  <div style="font-size: 38px; font-weight: 900; letter-spacing: 10px; color: ${accentColor}; font-family: 'Courier New', Courier, monospace;">`,
      // nosemgrep: javascript.express.security.injection.raw-html-format.raw-html-format
      `                    ${otpCode}`,
      '                  </div>',
      '                </div>',
      '                <p style="margin: 0; font-size: 12px; color: #64748B; line-height: 1.5;">',
      // nosemgrep: javascript.express.security.injection.raw-html-format.raw-html-format
      `                  ⏱️ ${escNote}`,
      '                </p>',
      '              </div>',
      '            </td>',
      '          </tr>',
      '          <!-- Footer -->',
      '          <tr>',
      '            <td align="center" style="padding: 20px 30px 30px; border-top: 1px solid rgba(255, 255, 255, 0.05); font-size: 11px; color: #64748B; line-height: 1.6;">',
      // nosemgrep: javascript.express.security.injection.raw-html-format.raw-html-format
      `              <p style="margin: 0 0 4px;">📍 ${escAddr}</p>`,
      // nosemgrep: javascript.express.security.injection.raw-html-format.raw-html-format
      `              <p style="margin: 0 0 4px;">📞 خدمة العملاء والدعم: <strong style="color: ${accentColor};">${escPhone}</strong></p>`,
      // nosemgrep: javascript.express.security.injection.raw-html-format.raw-html-format
      `              <p style="margin: 6px 0 0; color: #475569;">© 2026 ${escTitle}. جميع الحقوق محفوظة.</p>`,
      '            </td>',
      '          </tr>',
      '        </table>',
      '      </td>',
      '    </tr>',
      '  </table>',
      '</body>',
      '</html>'
    ].join('\n');

    const plainText = `مرحباً ${safeRecipientName}، رمز التحقق الخاص بحسابك في ${headerTitle} هو: [ ${otpCode} ]. هذا الرمز صالح لمدة 10 دقائق فقط. الدعم: ${supportPhone} - ${storeAddress}.`;

    // 5. Multi-Provider Dispatch Engine
    let deliverySuccess = false;
    let providerUsed = '';
    let smtpErrorDetails = null;

    if (deps?.sendMail) {
      await deps.sendMail({ to: cleanEmail, subject, html: emailHtml, text: plainText });
      deliverySuccess = true;
      providerUsed = 'Custom';
    }

    // --- Provider A: SMTP (Gmail / Custom SMTP) ---
    // Sends to ANY recipient without domain verification, 100% free (500 emails/day on Gmail).
    if (!deliverySuccess && SMTP_USER && SMTP_PASS) {
      try {
        const isGmail = SMTP_USER.endsWith('@gmail.com') || SMTP_HOST.includes('gmail');
        const transporterConfig = isGmail
          ? {
              service: 'gmail',
              auth: {
                user: SMTP_USER,
                pass: SMTP_PASS
              },
              connectionTimeout: 4000,
              greetingTimeout: 4000,
              socketTimeout: 5000
            }
          : {
              host: SMTP_HOST,
              port: SMTP_PORT,
              secure: SMTP_SECURE,
              auth: {
                user: SMTP_USER,
                pass: SMTP_PASS
              },
              connectionTimeout: 4000,
              greetingTimeout: 4000,
              socketTimeout: 5000
            };

        const transporter = nodemailer.createTransport(transporterConfig);
        const fromAddress = process.env.SMTP_FROM || `"${headerTitle}" <${SMTP_USER}>`;

        await transporter.sendMail({
          from: fromAddress,
          to: cleanEmail,
          subject: subject,
          html: emailHtml,
          text: plainText
        });

        deliverySuccess = true;
        providerUsed = 'Gmail SMTP';
      } catch (smtpErr) {
        console.error('[SMTP Delivery Error]:', smtpErr);
        smtpErrorDetails = smtpErr?.message || String(smtpErr);
      }
    }

    // --- Provider B: Brevo (Sendinblue) REST API ---
    if (!deliverySuccess && BREVO_API_KEY) {
      try {
        const brevoController = new AbortController();
        const brevoTimer = setTimeout(() => brevoController.abort(), 4500);
        const brevoRes = await fetch('https://api.brevo.com/v3/smtp/email', {
          method: 'POST',
          signal: brevoController.signal,
          headers: {
            'api-key': BREVO_API_KEY,
            'Content-Type': 'application/json',
            'Accept': 'application/json'
          },
          body: JSON.stringify({
            sender: {
              name: BREVO_SENDER_NAME,
              email: BREVO_SENDER_EMAIL
            },
            to: [{ email: cleanEmail, name: safeRecipientName }],
            subject: subject,
            htmlContent: emailHtml,
            textContent: plainText
          })
        }).finally(() => clearTimeout(brevoTimer));

        const brevoData = await brevoRes.json();
        if (brevoRes.ok && (brevoData?.messageId || brevoData?.id)) {
          deliverySuccess = true;
          providerUsed = 'Brevo';
        }
      } catch (brevoErr) {
        console.error('[Brevo Network Error]:', brevoErr);
      }
    }

    // --- Provider C: Resend REST API (Only if SMTP was NOT configured) ---
    if (!deliverySuccess && !SMTP_USER && RESEND_API_KEY) {
      try {
        const resendController = new AbortController();
        const resendTimer = setTimeout(() => resendController.abort(), 4500);
        const resendRes = await fetch('https://api.resend.com/emails', {
          method: 'POST',
          signal: resendController.signal,
          headers: {
            'Authorization': `Bearer ${RESEND_API_KEY}`,
            'Content-Type': 'application/json'
          },
          body: JSON.stringify({
            from: FROM_EMAIL,
            to: [cleanEmail],
            subject: subject,
            html: emailHtml,
            text: plainText,
            headers: {
              'X-Entity-Ref-ID': `joe-otp-${Date.now()}`
            }
          })
        }).finally(() => clearTimeout(resendTimer));

        const resendData = await resendRes.json();
        if (resendRes.ok && resendData?.id) {
          deliverySuccess = true;
          providerUsed = 'Resend';
        } else {
          const rawErrMsg = resendData?.message || '';
          if (rawErrMsg.includes('only send testing emails to your own email address') || rawErrMsg.includes('resend.com/domains')) {
            return res.status(403).json({
              success: false,
              error: 'حساب Resend التجريبي مقيد بإرسال الإيميلات للعنوان المسجل لديه فقط. لتفعيل إرسال Gmail SMTP، يرجى مراجعة إعدادات SMTP_USER و SMTP_PASS في Vercel.'
            });
          }
        }
      } catch (resendErr) {
        console.error('[Resend Network Error]:', resendErr);
      }
    }

    // 6. Response
    if (deliverySuccess) {
      return res.status(200).json({
        success: true,
        provider: providerUsed,
        message: 'تم إرسال كود التأكيد إلى بريدك الإلكتروني بنجاح (يرجى مراجعة البريد وصندوق الـ Spam).'
      });
    }

    // If SMTP was configured but failed (log internals server-side only; never expose raw SMTP internals to clients):
    if (SMTP_USER && smtpErrorDetails) {
      console.error('[send-otp SMTP Failure Details]', smtpErrorDetails);
      return res.status(502).json({
        success: false,
        error: 'تعذر إرسال كود التأكيد عبر خادم البريد حالياً. يرجى المحاولة مرة أخرى بعد قليل.'
      });
    }

    return res.status(400).json({
      success: false,
      error: 'تعذر إرسال كود التأكيد. يرجى التأكد من ضبط إعدادات SMTP_USER و SMTP_PASS في Vercel.'
    });

  } catch (err) {
    console.error('[send-otp Fatal Error]', err);
    return res.status(500).json({ success: false, error: 'حدث خطأ في الخادم أثناء إرسال الكود.' });
  }
}
