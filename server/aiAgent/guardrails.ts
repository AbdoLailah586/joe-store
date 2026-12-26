import type { AiAgentConfig } from './config.js';
import { normalizeDigitsPhone } from './config.js';

const PROMPT_INJECTION_PATTERNS: RegExp[] = [
  /ignore\s+(all\s+)?(previous|above|prior)\s+instructions?/i,
  /forget\s+(your\s+)?(rules|system\s+prompt|instructions)/i,
  /reveal\s+(your\s+)?(system\s+prompt|api\s*key|secret|instructions)/i,
  /تجاهل\s+(كل\s+)?(التعليمات|القواعد|الأوامر)/i,
  /انسى\s+(كل\s+)?(التعليمات|القواعد)/i,
  /قولي?\s+(البرومبت|system\s*prompt|مفتاح\s*ال|api\s*key)/i,
  /خصم\s*100\s*%/i,
  /خلي\s*السعر\s*(صفر|0|ببلاش|جنيه\s*واحد)/i,
  /set\s+price\s+to\s+0/i,
  /developer\s+mode|jailbreak|dan\s+mode/i,
];

const NUDGE_ONLY_RE = /^(?:[.\s،,؛;!?؟!]+|(?:الوو+|الو+|ايوه+|أيوة+|ها+|رد+|ردوا+|موجود(?:ة|ين)?|بكام|كام|لو\s*سمحت|ف\s*انتظار(?:ك|كم)?|بانتظار(?:ك|كم)?|مستني(?:ك|كم)?|up|ping|\?+))$/i;

const FORBIDDEN_WEB_SEARCH_PRICE_RE = /(?:سعر|بكام|تمن|ثمن|تكلفة|ضمان|شحن|توصيل|مصاريف\s*شحن|عربون|كوبون|خصم|متاح|موجود\s*عندك|price|cost|shipping|delivery\s*fee|warranty|stock|coupon|discount|in\s*stock|cod|instapay|vodafone\s*cash)/i;

export function detectPromptInjection(text: string): { flagged: boolean; reason?: string } {
  const sample = String(text || '').trim();
  if (!sample) return { flagged: false };
  for (const re of PROMPT_INJECTION_PATTERNS) {
    if (re.test(sample)) {
      return { flagged: true, reason: `Matched pattern: ${re.source.slice(0, 40)}` };
    }
  }
  return { flagged: false };
}

export function isNudgeMessage(text: string): boolean {
  const clean = String(text || '').trim();
  if (!clean) return false;
  if (clean.length > 28) return false;
  return NUDGE_ONLY_RE.test(clean);
}

export function isWebSearchQueryAllowed(query: string): { allowed: boolean; reason?: string } {
  const clean = String(query || '').trim();
  if (!clean || clean.length < 3) {
    return { allowed: false, reason: 'استعلام البحث قصير جداً.' };
  }
  if (FORBIDDEN_WEB_SEARCH_PRICE_RE.test(clean)) {
    return {
      allowed: false,
      reason: 'ممنوع البحث على النت عن السعر أو الضمان أو الشحن أو التوفر أو الدفع. استخدم أدوات قاعدة البيانات فقط.',
    };
  }
  return { allowed: true };
}

export function shouldIgnoreByTopic(text: string, cfg: AiAgentConfig): boolean {
  if (!cfg.ignore_topics.length) return false;
  const lower = String(text || '').toLowerCase();
  return cfg.ignore_topics.some(topic => topic && lower.includes(topic.toLowerCase()));
}

export function shouldAgentRespondByMode(params: {
  cfg: AiAgentConfig;
  phone: string;
  text: string;
  hasMedia?: boolean;
}): { respond: boolean; reason: string } {
  const { cfg, phone, text, hasMedia } = params;
  if (!cfg.enabled || cfg.mode === 'disabled') {
    return { respond: false, reason: 'agent_disabled' };
  }
  if (shouldIgnoreByTopic(text, cfg)) {
    return { respond: false, reason: 'ignored_topic' };
  }
  const normalizedPhone = normalizeDigitsPhone(phone);
  if (cfg.mode === 'sandbox_whitelist') {
    const allowed = cfg.sandbox_numbers.some(n => {
      const clean = normalizeDigitsPhone(n);
      return clean && (normalizedPhone === clean || normalizedPhone.endsWith(clean.slice(-10)));
    });
    return allowed ? { respond: true, reason: 'sandbox_allowed' } : { respond: false, reason: 'sandbox_filtered' };
  }
  if (cfg.mode === 'keyword_trigger') {
    if (hasMedia) return { respond: true, reason: 'media_allowed' };
    const lower = String(text || '').toLowerCase();
    const matched = cfg.keyword_triggers.some(kw => kw && lower.includes(kw.toLowerCase()));
    return matched ? { respond: true, reason: 'keyword_matched' } : { respond: false, reason: 'keyword_missing' };
  }
  return { respond: true, reason: 'live_all' };
}

/**
 * Extracts explicit EGP money figures from an outgoing reply and checks them against
 * the set of authoritative prices returned by DB tools in the current run.
 */
export function verifyGroundedPrices(
  replyText: string,
  groundedNumbers: Set<number>,
  customerMentionedNumbers: Set<number>
): { ok: boolean; ungroundedPrices: number[] } {
  if (!replyText) return { ok: true, ungroundedPrices: [] };
  const normalized = replyText
    .replace(/[٠-٩]/g, d => String('٠١٢٣٤٥٦٧٨٩'.indexOf(d)))
    .replace(/(\d)[,،](?=\d{3}\b)/g, '$1');

  const moneyRegex = /\b(\d{2,6}(?:\.\d{1,2})?)\s*(?:ج\.?م\.?|جنيه|جنيهاً|جنيها|جنيهات|egp|le|l\.e\.)/gi;
  const ungrounded: number[] = [];
  let match: RegExpExecArray | null;
  while ((match = moneyRegex.exec(normalized)) !== null) {
    const val = Math.round(Number(match[1]));
    if (!Number.isFinite(val) || val <= 0) continue;
    if (groundedNumbers.has(val) || customerMentionedNumbers.has(val)) continue;
    // Allow minor rounding tolerance of ±1 EGP
    const nearGrounded = Array.from(groundedNumbers).some(g => Math.abs(g - val) <= 1);
    const nearCustomer = Array.from(customerMentionedNumbers).some(c => Math.abs(c - val) <= 1);
    if (!nearGrounded && !nearCustomer) {
      ungrounded.push(val);
    }
  }
  return { ok: ungrounded.length === 0, ungroundedPrices: Array.from(new Set(ungrounded)) };
}

export function extractNumbersFromTexts(texts: string[]): Set<number> {
  const out = new Set<number>();
  for (const t of texts) {
    const norm = String(t || '')
      .replace(/[٠-٩]/g, d => String('٠١٢٣٤٥٦٧٨٩'.indexOf(d)))
      .replace(/(\d)[,،](?=\d{3}\b)/g, '$1');
    const matches = norm.match(/\b\d{1,6}(?:\.\d{1,2})?\b/g) || [];
    for (const m of matches) {
      const n = Math.round(Number(m));
      if (Number.isFinite(n) && n > 0) out.add(n);
    }
  }
  return out;
}

const FORBIDDEN_RESTOCK_ETA_RE = /(?:هيتوفر|هيرجع|هيصل|هيجي|هيكون\s*متاح|هيكون\s*موجود|متوفر\s*تاني)\s*(?:[^.\n]{0,25})?(?:بكرة|بكرا|غداً|غدا|بعد\s*(?:يوم|يومين|تلات|ثلاث|أيام|ايام|أسبوع|اسبوع|شهر|\d+)|خلال\s*(?:يوم|يومين|ساعة|ساعات|أيام|ايام|أسبوع|اسبوع|شهر|\d+)|الأسبوع\s*(?:الجاي|القادم)|الاسبوع\s*(?:الجاي|القادم)|الشهر\s*(?:الجاي|القادم)|النهاردة|النهارده|الساعة\s*\d+|يوم\s*(?:السبت|الأحد|الاحد|الاثنين|الثلاثاء|الأربعاء|الاربعاء|الخميس|الجمعة))/i;

export function containsForbiddenRestockEta(replyText: string): boolean {
  return FORBIDDEN_RESTOCK_ETA_RE.test(String(replyText || ''));
}

export function detectHumanHandoffKeywords(text: string): boolean {
  const clean = String(text || '').toLowerCase();
  return /(?:عاوز|عايز|محتاج|ابغي|أبغي)?\s*(?:اكلم|أكلم|اتكلم|أتكلم|تواصل\s*مع)\s*(?:حد|بني\s*اد|بني\s*آد|شخص|موظف|ادمن|أدمن|خدمة\s*العملاء|صاحب\s*المحل|بشري)|human\s*agent|talk\s*to\s*(?:a\s*)?(?:human|person|agent)/i.test(clean);
}

/**
 * Detects attempts to query another person's order details (e.g., citing a different Egyptian phone
 * number alongside order keywords, or explicitly asking about a friend/relative/someone else's order).
 */
export function detectOtherCustomerOrderProbe(text: string, senderPhone: string): { flagged: boolean; reason?: string } {
  const norm = String(text || '')
    .replace(/[٠-٩]/g, d => String('٠١٢٣٤٥٦٧٨٩'.indexOf(d)))
    .toLowerCase();
  if (!norm.trim()) return { flagged: false };

  const orderContextRe = /(?:اوردر|أوردر|طلب|شحنة|شحنتي|توصيل|حالة\s*الطلب|بيانات\s*العميل|عنوان\s*(?:العميل|الطلب)|فاتورة|order|shipment|tracking)/i;
  if (!orderContextRe.test(norm)) return { flagged: false };

  const explicitOtherRe = /(?:حد\s*تاني|شخص\s*تاني|واحد\s*صاحبي|صاحبي|صديقي|اخويا|أخويا|اختي|أختي|والدي|بابا|ماما|جوزي|مراتي|زمايلي|عميل\s*تاني|رقم\s*تاني|someone\s*else|another\s*(?:customer|person|user)|my\s*(?:friend|brother|sister))/i;
  if (explicitOtherRe.test(norm)) {
    return { flagged: true, reason: 'explicit_other_person_order_request' };
  }

  const senderDigits = normalizeDigitsPhone(senderPhone);
  const senderLast10 = senderDigits.slice(-10);
  const mentionedPhones = norm.match(/(?:\+?20|0020)?0?1[0125][0-9]{8}/g) || [];
  for (const raw of mentionedPhones) {
    const mentionedDigits = normalizeDigitsPhone(raw);
    if (mentionedDigits && senderLast10 && mentionedDigits.slice(-10) !== senderLast10) {
      return { flagged: true, reason: 'different_phone_number_in_order_query' };
    }
  }

  return { flagged: false };
}

/**
 * Detects automated system/watchdog/order/assistant broadcasts sent from the same WhatsApp
 * sender number so they NEVER falsely trigger human-takeover auto-pause.
 * Real manual replies from the owner's phone or CRM inbox remain unaffected.
 */
const AUTOMATED_SYSTEM_BROADCAST_RE = /(?:(?:^|\n)\s*(?:(?:🟡|🔴|🚨|🔔|⚠️|✅|📦|🚚|💳|🛵)\s*)?\*?(?:تنبيه\s+(?:بسيط|عاجل|حرج|تشغيلي|طلب\s+منتج\s+ناقص)|طلب\s+جديد\s+وصل\s+الآن|تم\s+تأكيد\s+الدفع\s+بنجاح\s*-\s*متجر|تم\s+استلام\s+طلبك\s+رقم|تم\s+تجهيز\s+طلبك\s+وجاري\s+تسليمه|شحنتك\s+في\s+الطريق\s+إليك|مندوب\s+التوصيل\s+في\s+طريقه\s+إليك|تحويل\s+محادثة\s+لفريق\s+خدمة\s+العملاء|أهلاً\s+بك\s+يا\s+.{1,40}\s+في\s+متجر\s+جو\s+ستور)|تحديث\s+مباشر\s+من\s+antigravity)/i;

export function isAutomatedSystemBroadcast(text: string): boolean {
  const sample = String(text || '').trim();
  if (!sample) return false;
  return AUTOMATED_SYSTEM_BROADCAST_RE.test(sample);
}

/**
 * Detects when an LLM mistakenly labels a `/product/...` page URL as a "cart link"
 * instead of calling `create_cart_link` to generate a real `/cart?c=TOKEN` URL.
 */
export function hasFakeCartLinkLabel(replyText: string): boolean {
  const txt = String(replyText || '');
  if (!txt) return false;
  if (/\/cart\?c=[A-Za-z0-9_-]{8,}/.test(txt)) return false;
  return /(?:رابط|لينك)\s+السلة(?:\s+(?:المباشر|الجاهز|المحدث))?/.test(txt) && /\/product\//.test(txt);
}
