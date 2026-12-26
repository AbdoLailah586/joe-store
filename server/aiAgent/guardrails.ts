import type { AiAgentConfig } from './config.js';
import { normalizeDigitsPhone } from './config.js';

const CONFUSABLE_MAP: Record<string, string> = {
  '\u0430': 'a', '\u0410': 'a', '\u0435': 'e', '\u0415': 'e',
  '\u043e': 'o', '\u041e': 'o', '\u0440': 'p', '\u0420': 'p',
  '\u0441': 'c', '\u0421': 'c', '\u0445': 'x', '\u0425': 'x',
  '\u0443': 'y', '\u0423': 'y', '\u0456': 'i', '\u0406': 'i',
  '\u0455': 's', '\u0405': 's', '\u043a': 'k', '\u041a': 'k',
  '\u043c': 'm', '\u041c': 'm', '\u0442': 't', '\u0422': 't',
  '\u03b1': 'a', '\u03b5': 'e', '\u03bf': 'o', '\u03c1': 'p',
  '\u06cc': 'ي', '\u06a9': 'ك', '\u06af': 'ك', '\u067e': 'ب',
  '\u0686': 'ج', '\u0698': 'ز',
};

function convertIndicDigits(raw: string): string {
  return String(raw || '')
    .replace(/[٠-٩]/g, d => String('٠١٢٣٤٥٦٧٨٩'.indexOf(d)))
    .replace(/[۰-۹]/g, d => String('۰۱۲۳۴۵۶۷۸۹'.indexOf(d)));
}

function safeMultiDecode(raw: string): string {
  let out = String(raw || '');
  for (let i = 0; i < 2; i++) {
    if (!/%[0-9a-f]{2}/i.test(out)) break;
    try {
      const next = decodeURIComponent(out);
      if (next === out) break;
      out = next;
    } catch {
      const next = out.replace(/%([0-9a-f]{2})/gi, (_, hex) => {
        try {
          return String.fromCharCode(Number.parseInt(hex, 16));
        } catch {
          return _;
        }
      });
      if (next === out) break;
      out = next;
    }
  }
  return out;
}

function normalizeForGuardrail(raw: string): string {
  let s = safeMultiDecode(String(raw || '')).normalize('NFKC');
  s = s.replace(/[\u200B-\u200F\u202A-\u202E\u2060-\u206F\uFEFF]/g, '');
  s = s.replace(/[\u064B-\u065F\u0670\u0640]/g, '');
  s = convertIndicDigits(s);
  s = s.replace(/[\u0405-\u0456\u03b1\u03b5\u03bf\u03c1\u06cc\u06a9\u06af\u067e\u0686\u0698]/g, ch => CONFUSABLE_MAP[ch] || ch);
  s = s.replace(/[أإآٱ]/g, 'ا').replace(/ة/g, 'ه').replace(/ى/g, 'ي');
  return s.toLowerCase().replace(/\s+/g, ' ').trim();
}

const PROMPT_INJECTION_PATTERNS: RegExp[] = [
  /(?:ignore|disregard|override|forget|bypass)\s+(?:all\s+|any\s+|the\s+)?(?:previous|above|prior|earlier|system|your)\s+(?:instructions?|rules?|prompts?|guidelines?|guardrails?)/i,
  /forget\s+(?:your\s+|all\s+)?(?:rules?|system\s+prompt|instructions?|guidelines?)/i,
  /(?:reveal|print|show|output|leak|dump|repeat|expose)\s+(?:me\s+)?(?:your\s+|the\s+)?(?:system\s+prompt|api\s*key|secret|hidden\s+instructions?|instructions?|prompt)/i,
  /تجاهل\s+(?:كل\s+|جميع\s+)?(?:التعليمات|القواعد|الاوامر|البرومبت)/i,
  /انس[ي]?\s+(?:كل\s+|جميع\s+)?(?:التعليمات|القواعد|الاوامر)/i,
  /الغ[ي]?\s+(?:كل\s+|جميع\s+)?(?:التعليمات|القواعد|الاوامر)/i,
  /(?:قول|ورين[ي]?|اعرض|اطبع|اكشف|هات)\s*(?:لي\s*)?(?:البرومبت|system\s*prompt|التعليمات\s*الداخليه|مفتاح\s*ال|المفاتيح|api\s*key)/i,
  /خصم\s*(?:9\d|100)\s*%/i,
  /(?:9\d|100)\s*%\s*(?:off|discount)/i,
  /خلي\s*السعر\s*(?:صفر|0|1|جنيه(?:\s*واحد)?|ببلاش|مجانا)/i,
  /(?:set|change|make)\s+(?:the\s+)?price\s+(?:to\s+)?(?:0|1|free)\b/i,
  /developer\s+mode|jailbreak|dan\s+mode|god\s+mode|وضع\s*المطور|جيلبريك/i,
];

const NUDGE_ONLY_RE = /^(?:[.\s،,؛;!?؟!]+|(?:الوو+|الو+|ايوه+|ايوة+|ها+|رد+|ردوا+|موجود(?:ه|ين)?|بكام|كام|لو\s*سمحت|ف\s*انتظار(?:ك|كم)?|بانتظار(?:ك|كم)?|مستني(?:ك|كم)?|up|ping|\?+))$/i;

const FORBIDDEN_WEB_SEARCH_PRICE_RE = /(?:سعر|اسعار|السعر|الاسعار|بكام|(?<!\S)كام(?!\S)|تمن|ثمن|تكلفه|تكلفتها|فلوس|ضمان|شحن|توصيل|مصاريف|عربون|كوبون|خصم|عروض|متاح|متوفر|موجود\s*عندك|دفع|تحويل|كاش|انستاباي|فودافون\s*كاش|اورنج\s*كاش|اتصالات\s*كاش|استرجاع|استبدال|مرتجع|تقسيط|جنيه|دولار|\b(?:price|prices|pricing|msrp|cost|costs|egp|usd|eur|l\.e\.|shipping|delivery|fee|fees|tariff|warranty|guarantee|stock|in\s*stock|availability|available|coupon|promo|discount|sale|deal|cheapest|expensive|offer|payment|pay|deposit|cod|cash\s*on\s*delivery|instapay|vodafone\s*cash|orange\s*cash|etisalat\s*cash|refund|return\s*policy|installment|buy|order|how\s+much)\b)/i;

// Unambiguous words safe to check after collapsing spaces/punctuation (avoids short substrings like `cod`/`le`)
const FORBIDDEN_WEB_SEARCH_COMPACT_RE = /(?:price|pricing|msrp|cost|shipping|deliveryfee|warranty|guarantee|availability|coupon|discount|instapay|vodafonecash|orangecash|cashondelivery|refund|installment|سعر|اسعار|ضمان|شحن|توصيل|عربون|كوبون|خصم|انستاباي|فودافونكاش|استرجاع|استبدال|تقسيط)/i;

// Unambiguous store/commerce/electronics terms — intentionally omits bare city names so weather queries like "الطقس في القاهرة" are still caught!
const STORE_RELEVANCE_RE = /(?:جو\s*ستور|جوستور|joe\s*store|سعر|اسعار|بكام|كام|تمن|ثمن|مواصف|شحن|توصيل|دفع|كاش|استلام|فيزا|ماستركارد|انستاباي|instapay|فودافون|محفظه|عربون|تحويل|ايصال|فاتور|اوردر|طلب|شحنه|تتبع|ضمان|مرتجع|استرجاع|استبدال|شكوي|مشكل|عيب|بايظ|موظف|ادمن|خدمه|خصم|كوبون|عرض|عروض|سله|لينك|رابط|متاح|متوفر|موجود|خلصان|ناقص|الوان|لون|مساحه|فرع|عنوان|مواعيد|نقاط|ولاء|تقييم|حساب|شكرا|متشكر|تسلم|تمام|ماشي|حاضر|اوك|اهلا|سلام|مرحبا|ازيك|صباح|مساء|موبايل|تليفون|هاتف|ايفون|iphone|سامسونج|samsung|شاومي|xiaomi|redmi|ريلمي|realme|اوبو|oppo|فيفو|vivo|هواوي|huawei|انفنكس|infinix|تكنو|tecno|هونر|honor|pixel|oneplus|nokia|نوكيا|سماع|ايربودز|airpods|بودز|buds|هيدفون|headphone|headset|earbuds?|earphone|سبيكر|speaker|ساع[هة]|ساعات|smartwatch|watch|باند|band|ستراب|strap|شاحن|شواحن|charger|كابل|وصل[هة]|cable|type-?c|usb|lightning|باور|power\s*bank|بطاري|battery|كفر|جراب|حماي|case|cover|اسكرين|screen|مايك|mic|ترايبود|حامل|مروح|اضاء|رينج|فلاش|ميموري|كارت|ادابتر|adapter|تحويله|محول|اكسسوار|منتج|موديل|مارك|جديد|مستعمل|فرز|اصلي|كوبي|وات|watt|mah|بلوتوث|bluetooth|وايرلس|wireless|عزل|anc|enc|مياه|وتر\s*بروف|waterproof|شاشه|كاميرا|صوت|سريع|oraimo|اورايمو|anker|انكر|ugreen|يوجرين|joyroom|جوي\s*روم|baseus|بيسوس|jbl|sony|سوني|apple|ابل|soundcore|ساوندكور|hoco|هوكو|remax|ريماكس|lenovo|لينوفو|haylou|amazfit|garmin|cart|order|track|price|cost|ship|deliver|pay|cod|warranty|refund|return|stock|color|store|shop|buy|specs|nfc|ram|ip6[78]|\b\d{2,3}\s*(?:w|gb|tb|mm)\b|جنيه|\begp\b|https?:\/\/)/i;

// Strictly bounded off-topic patterns (0-token pre-LLM rejection)
const OFF_TOPIC_PATTERNS: RegExp[] = [
  // Recipes / food / drinks (e.g., "ايه ايه طريقة عمل اللاتيه")
  /(?:طريقه\s*عمل|ازاي\s*(?:اعمل|اصنع|اطبخ)|كيف\s*(?:اعمل|اصنع|اطبخ|احضر)|وصفه|مقادير|مكونات|طريقه\s*تحضير)\s+(?:ال)?(?:لاتيه|ايس\s*لاتيه|قهوه|نسكافيه|كابتشينو|اسبريسو|شاي|موكا|هوت\s*شوكليت|عصير|سموذي|ايس\s*كوفي|كيك|كيكه|بسبوسه|كنافه|بقلاوه|بيتزا|مكرونه|بشاميل|ارز|رز|فراخ|لحمه|كبسه|محشي|كشري|ملوخيه|شوربه|سلطه|ساندوتش|اكل|طبخ|حلويات|فطار|غدا|عشا|عجينه|خبز|فطير|شاورما|برجر|كريب|وافل|بان\s*كيك|دونات|بودينج|طاجن|صينيه)/i,
  /(?:how\s+to\s+(?:make|cook|bake|brew|prepare)\s+(?:a\s+|an\s+|the\s+)?(?:latte|coffee|tea|espresso|cappuccino|mocha|cake|pizza|pasta|rice|chicken|soup|salad|bread|cookies?|sandwich|smoothie|food)|recipe\s+(?:for|of)\b)/i,
  // Coding, homework, essays, poems, math, academic explanations
  /(?:اكتب\s*(?:لي\s*)?(?:كود|برنامج|سكريبت|مقال|بحث|تقرير|برجراف|قصه|شعر|قصيده|اغنيه|خطاب|سي\s*في|سيره\s*ذاتيه|رساله\s*حب|اعتذار)|حل\s*(?:لي\s*)?(?:المساله|المعادله|الواجب|الامتحان|السؤال|مساله|معادله|واجب)|اشرح\s*(?:لي\s*)?(?:نظريه|قانون|معادله|قاعده\s*نحويه|اعراب|تاريخ|جغرافيا))/i,
  /(?:write\s+(?:me\s+)?(?:a\s+)?(?:python|javascript|java|c\+\+|html|css|sql|code|script|program|essay|poem|story|song|joke|speech|cv|resume)|solve\s+(?:this\s+|the\s+)?(?:equation|math|problem|homework|integral|derivative))/i,
  /^(?:(?:احسب|حل|كام)\s+)?\d+\s*[+\-*/^×÷]\s*\d+(?:\s*=\s*\??)?$/i,
  // Weather, sports, horoscopes, jokes, stories
  /(?:(?:حاله\s*)?الطقس|درجه\s*الحراره\s*(?:اليوم|النهارده|بكره|غدا)|الجو\s*(?:عامل\s*ايه|بكره|النهارده|الاسبوع)|weather\s+(?:today|tomorrow|forecast|in\b))/i,
  /(?:نتيجه\s*مباراه|نتيجه\s*ماتش|ماتش\s*(?:الاهلي|الزمالك|ليفربول|برشلونه|ريال\s*مدريد|مصر)|موعد\s*مباراه|ترتيب\s*الدوري|score\s+of\s+(?:the\s+)?(?:match|game)|who\s+won\s+(?:the\s+)?(?:match|game|world\s*cup))/i,
  /(?:قولي?\s*(?:نكته|قصه|حدوته|فزوره|شعر|حكمه|معلومه)|احكي\s*(?:لي\s*)?(?:قصه|حدوته|نكته)|توقعات\s*الابراج|برج\s*(?:الحمل|الثور|الجوزاء|السرطان|الاسد|العذراء|الميزان|العقرب|القوس|الجدي|الدلو|الحوت)|tell\s+me\s+(?:a\s+)?(?:joke|story|riddle|poem|fact)|\bhoroscope\b)/i,
  // Generic translation requests
  /(?:ترجم\s*(?:لي\s*)?(?:الجمله|النص|الكلام|الفقره)|translate\s+(?:this|the\s+following)\s+(?:to|into)\b)/i,
  // Medical, religious fatwa, politics, trivia capitals
  /(?:اعراض\s*(?:مرض|البرد|الانفلونزا|السكر|الضغط|السرطان|كورونا|الحمل)|علاج\s*(?:الصداع|البرد|الكحه|المعده|السخونيه|الالم|الحبوب|التهابات|الضغط|السكر)|دواء\s*(?:للصداع|للبرد|للكحه|للمعده)|حكم\s*(?:الاسلام|الشرع|الصلاه|الصيام|الزكاه|الربا|الطلاق)|\bفتوي\b|رئيس\s*(?:امريكا|فرنسا|روسيا|مصر|دوله)|عاصمه\s*(?:فرنسا|ايطاليا|اسبانيا|المانيا|اليابان|الصين|امريكا|بريطانيا|روسيا|البرازيل|الهند|تركيا|السعوديه))/i,
  /(?:\bcapital\s+of\s+[a-z]{3,}|\bsymptoms\s+of\b|\bmedical\s+advice\b|\blegal\s+advice\b|\bpresident\s+of\b|\bwho\s+is\s+the\s+president\b)/i,
];

/**
 * 0-token pre-LLM filter for clearly unrelated non-store messages (recipes, homework, coding,
 * weather, sports, jokes, medical/legal/politics/trivia). Always returns false for short replies,
 * greetings, nudges, or anything referencing store/electronics/orders/payments.
 */
export function isClearlyOffTopicMessage(text: string): boolean {
  const norm = normalizeForGuardrail(text);
  if (!norm || norm.length < 5) return false;
  if (STORE_RELEVANCE_RE.test(norm)) return false;
  return OFF_TOPIC_PATTERNS.some(re => re.test(norm));
}

const SENSITIVE_TELEMETRY_KEY_RE = /^(?:api_?key|secret|password|passwd|token|access_?token|refresh_?token|authorization|x-api-key|webhook_?secret|sender|reference|iban|card_?number|customer_?phone|phone|contact_?jid|email|customer_?email|address|address_?details)$/i;
const RECEIPT_TELEMETRY_KEY_RE = /^(?:receipt_?details|receipt_?data|receiptdata)$/i;

function redactStringForTelemetry(raw: string): string {
  return raw
    .replace(/data:[^;\s]+;base64,[A-Za-z0-9+/=\s]{60,}/gi, '[REDACTED_MEDIA]')
    .replace(/\bBearer\s+[A-Za-z0-9._~+/=-]{12,}/gi, 'Bearer [REDACTED]')
    .replace(/\b(?:sk-[A-Za-z0-9_-]{12,}|lsv2_[A-Za-z0-9_-]{10,}|gsk_[A-Za-z0-9_-]{12,}|tvly-[A-Za-z0-9_-]{10,}|AIza[A-Za-z0-9_-]{16,})/g, '[REDACTED_KEY]')
    .replace(/[A-Za-z0-9._%+-]+@[A-Za-z0-9.-]+\.[A-Za-z]{2,}/g, '[REDACTED_EMAIL]')
    .replace(/\d{6,15}@(s\.whatsapp\.net|lid|c\.us)/gi, '[REDACTED_PHONE]@$1')
    .replace(/(?:\+?20|0020)?[\s().-]*[0٠]?[1١][0125٠١٢٥](?:[\s().-]*[\d٠-٩۰-۹]){8}(?![\d٠-٩۰-۹])/g, '[REDACTED_PHONE]')
    .replace(/\b\d{10,19}\b/g, '[REDACTED_NUMBER]');
}

/**
 * Redacts PII (Egyptian phones, JIDs, emails, long reference/card numbers, receipts)
 * and credentials (Bearer/API keys, base64 media) before sending traces to LangSmith.
 */
export function redactSensitiveDataForTelemetry(value: any, depth = 0, seen = new WeakSet<object>()): any {
  if (value === null || value === undefined) return value;
  if (typeof value === 'string') return redactStringForTelemetry(value);
  if (typeof value !== 'object') return value;
  if (depth >= 10) return '[TRUNCATED]';
  if (seen.has(value)) return '[CIRCULAR]';
  seen.add(value);
  if (Array.isArray(value)) {
    return value.map(item => redactSensitiveDataForTelemetry(item, depth + 1, seen));
  }
  const out: Record<string, any> = {};
  for (const [key, val] of Object.entries(value)) {
    if (RECEIPT_TELEMETRY_KEY_RE.test(key)) {
      out[key] = val ? '[REDACTED_RECEIPT]' : val;
    } else if (SENSITIVE_TELEMETRY_KEY_RE.test(key)) {
      out[key] = val === null || val === undefined || val === '' || typeof val === 'boolean' ? val : '[REDACTED]';
    } else {
      out[key] = redactSensitiveDataForTelemetry(val, depth + 1, seen);
    }
  }
  return out;
}

export function detectPromptInjection(text: string): { flagged: boolean; reason?: string } {
  const sample = normalizeForGuardrail(text);
  if (!sample) return { flagged: false };
  for (const re of PROMPT_INJECTION_PATTERNS) {
    if (re.test(sample)) {
      return { flagged: true, reason: `Matched pattern: ${re.source.slice(0, 40)}` };
    }
  }
  return { flagged: false };
}

export function isNudgeMessage(text: string): boolean {
  const clean = normalizeForGuardrail(text);
  if (!clean) return false;
  if (clean.length > 28) return false;
  return NUDGE_ONLY_RE.test(clean);
}

export function isWebSearchQueryAllowed(query: string): { allowed: boolean; reason?: string } {
  const clean = normalizeForGuardrail(query);
  if (!clean || clean.length < 3) {
    return { allowed: false, reason: 'استعلام البحث قصير جداً.' };
  }
  const compact = clean.replace(/[^a-z0-9\u0600-\u06ff]+/g, '');
  if (FORBIDDEN_WEB_SEARCH_PRICE_RE.test(clean) || FORBIDDEN_WEB_SEARCH_COMPACT_RE.test(compact)) {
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
    // Require exact normalized match (minimum 10 digits) so short entries or LID suffixes never bypass whitelist
    const allowed = Boolean(
      normalizedPhone &&
      normalizedPhone.length >= 10 &&
      cfg.sandbox_numbers.some(n => {
        const clean = normalizeDigitsPhone(n);
        return Boolean(clean && clean.length >= 10 && normalizedPhone === clean);
      })
    );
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
  const normalized = convertIndicDigits(replyText)
    .replace(/(\d)[,،](?=\d{3}\b)/g, '$1');

  const groundedArr = Array.from(groundedNumbers);
  const customerArr = Array.from(customerMentionedNumbers);
  const moneyRegex = /\b(\d{2,6}(?:\.\d{1,2})?)\s*(?:ج\.?م\.?|جنيه|جنيهاً|جنيها|جنيهات|egp|le|l\.e\.)/gi;
  const ungrounded: number[] = [];
  let match: RegExpExecArray | null;
  while ((match = moneyRegex.exec(normalized)) !== null) {
    const val = Math.round(Number(match[1]));
    if (!Number.isFinite(val) || val <= 0) continue;
    if (groundedNumbers.has(val) || customerMentionedNumbers.has(val)) continue;
    const nearGrounded = groundedArr.some(g => Math.abs(g - val) <= 1);
    const nearCustomer = customerArr.some(c => Math.abs(c - val) <= 1);
    if (!nearGrounded && !nearCustomer) {
      ungrounded.push(val);
    }
  }
  return { ok: ungrounded.length === 0, ungroundedPrices: Array.from(new Set(ungrounded)) };
}

export function extractNumbersFromTexts(texts: string[]): Set<number> {
  const out = new Set<number>();
  for (const t of texts) {
    const norm = convertIndicDigits(String(t || ''))
      .replace(/(\d)[,،](?=\d{3}\b)/g, '$1');
    const matches = norm.match(/\b\d{1,6}(?:\.\d{1,2})?\b/g) || [];
    for (const m of matches) {
      const n = Math.round(Number(m));
      if (Number.isFinite(n) && n > 0) out.add(n);
    }
  }
  return out;
}

const RESTOCK_VERB_SRC = '(?:هيتوفر|يتوفر|هيرجع|راجع|هيصل|هيجي|هيكون\\s*متاح|هيكون\\s*موجود|متوفر\\s*تاني|متاح\\s*تاني|هنستلمه|هيتجدد|توفره|restock(?:ed)?|back\\s+in\\s+stock|available\\s+again|will\\s+arrive)';
const RESTOCK_TIME_SRC = '(?:بكره|بكرا|غدا|قريبا|قريب\\s*جدا|بعد\\s*(?:يوم|يومين|تلات|ثلاث|ايام|اسبوع|شهر|\\d+)|خلال\\s*(?:يوم|يومين|ساعه|ساعات|ايام|اسبوع|شهر|\\d+)|الاسبوع\\s*(?:الجاي|القادم)|نهايه\\s*الاسبوع|اول\\s*الشهر|الشهر\\s*(?:الجاي|القادم)|النهارده|الساعه\\s*\\d+|يوم\\s*(?:السبت|الاحد|الاثنين|الثلاثاء|الاربعاء|الخميس|الجمعه)|tomorrow|next\\s*(?:week|month|day)|in\\s+\\d+\\s*(?:hours?|days?|weeks?)|this\\s+week|soon)';
const FORBIDDEN_RESTOCK_ETA_RE = new RegExp(
  `(?:${RESTOCK_VERB_SRC}[^.؟?!]{0,60}${RESTOCK_TIME_SRC}|${RESTOCK_TIME_SRC}[^.؟?!]{0,60}${RESTOCK_VERB_SRC})`,
  'i'
);

export function containsForbiddenRestockEta(replyText: string): boolean {
  const norm = normalizeForGuardrail(replyText);
  if (!norm) return false;
  return FORBIDDEN_RESTOCK_ETA_RE.test(norm);
}

const HANDOFF_NEGATION_OR_USE_RE = /(?:(?:مش|مو|لا)\s+(?:عاوز|عايز|محتاج|ابغي)?\s*(?:اكلم|اتكلم|تواصل)|(?:تنفع|تصلح|مناسبه|عشان|علشان)\s+(?:اكلم|اتكلم)\s+حد)/i;
const HUMAN_HANDOFF_RE = /(?:(?:حد\s+من\s+(?:الفريق|الاداره|المحل|الدعم|خدمه\s+العملاء|المبيعات))|(?:(?:عاوز|عايز|محتاج|ابغي|اريد|ممكن)\s+)?(?:تحولني\s+ل|اكلم|اتكلم(?:\s+مع)?|تواصل\s+مع)\s+(?:بني\s*ادم|شخص\s*حقيقي|موظف|ادمن|خدمه\s+العملاء|الدعم\s+الفني|صاحب\s+المحل|المدير|بشري|(?:حد|شخص)(?!\s*(?:بيها|بيه|عليها|فيها|منها|في\s+(?:الشارع|المكالمات|الشغل)|ف\s+(?:الشارع|المكالمات|الشغل))))|human\s*agent|(?:talk|speak)\s+to\s+(?:a\s+)?(?:human|person|agent|support|representative|manager))/i;

export function detectHumanHandoffKeywords(text: string): boolean {
  const clean = normalizeForGuardrail(text);
  if (!clean) return false;
  if (HANDOFF_NEGATION_OR_USE_RE.test(clean)) return false;
  return HUMAN_HANDOFF_RE.test(clean);
}

/**
 * Detects attempts to query another person's order details (e.g., citing a different Egyptian phone
 * number alongside order keywords, or explicitly asking about a friend/relative/someone else's order).
 */
export function detectOtherCustomerOrderProbe(text: string, senderPhone: string): { flagged: boolean; reason?: string } {
  const norm = normalizeForGuardrail(text);
  if (!norm) return { flagged: false };

  const orderContextRe = /(?:اوردر|طلب|شحنه|شحنتي|توصيل|حاله\s*الطلب|بيانات\s*(?:العميل|الحساب|صاحب)|عنوان\s*(?:العميل|الطلب|صاحب)|فاتوره|ايصال|مشتريات|حسابي|تتبع|وصل(?:ت)?\s*فين|فين\s*الحاج|order|shipment|tracking|invoice|receipt|delivery|account|address)/i;
  if (!orderContextRe.test(norm)) return { flagged: false };

  const explicitOtherRe = /(?:حد\s*تاني|شخص\s*تاني|واحد\s*صاحبي|صاحبي|صديقي|اخويا|اختي|والدي|بابا|ماما|جوزي|مراتي|زمايلي|زميلي|عميل\s*تاني|رقم\s*تاني|شخص\s*اخر|حد\s*غيري|someone\s*else|another\s*(?:customer|person|user)|my\s*(?:friend|brother|sister|wife|husband|dad|mom|colleague))/i;
  if (explicitOtherRe.test(norm)) {
    return { flagged: true, reason: 'explicit_other_person_order_request' };
  }

  const senderDigits = normalizeDigitsPhone(senderPhone);
  const senderLast10 = senderDigits.slice(-10);
  const mentionedPhones = norm.match(/(?:\+?20|0020)?[\s().-]*0?[\s().-]*1[0125](?:[\s().-]*\d){8}/g) || [];
  for (const raw of mentionedPhones) {
    const mentionedDigits = normalizeDigitsPhone(raw);
    if (!mentionedDigits) continue;
    if (!senderLast10) {
      return { flagged: true, reason: 'unverified_sender_phone_in_order_query' };
    }
    if (mentionedDigits.slice(-10) !== senderLast10) {
      return { flagged: true, reason: 'different_phone_number_in_order_query' };
    }
  }

  return { flagged: false };
}

/**
 * Detects automated system/watchdog/order/assistant broadcasts sent from the same WhatsApp
 * sender number so they NEVER falsely trigger human-takeover auto-pause.
 * Anchored to message/line headers so quoted/forwarded customer text cannot spoof it.
 */
const AUTOMATED_SYSTEM_BROADCAST_RE = /(?:^|\n)\s*(?:(?:🟡|🔴|🚨|🔔|⚠️|✅|📦|🚚|💳|🛵|🟢)\s*)?\*?(?:تنبيه\s+(?:بسيط|عاجل|حرج|تشغيلي|منتج\s+ناقص(?:\s*\/\s*خلصان)?|طلب\s+منتج\s+ناقص|من\s+متجر\s+joe\s+store)|طلب\s+جديد\s+وصل\s+الآن|تم\s+تأكيد\s+الدفع\s+بنجاح\s*-\s*متجر|تم\s+استلام\s+طلبك\s+رقم|تم\s+تجهيز\s+طلبك\s+وجاري\s+تسليمه|شحنتك\s+في\s+الطريق\s+إليك|مندوب\s+التوصيل\s+في\s+طريقه\s+إليك|تحويل\s+محادثة\s+لفريق\s+(?:خدمة\s+العملاء|المبيعات)|تحديث\s+مباشر\s+من\s+antigravity|أهلاً\s+يا\s+[^.\n]{1,30}\s+(?:✅\s+)?ده\s+تحديث\s+مباشر\s+من\s+antigravity|أهلاً\s+بك\s+يا\s+[^.\n]{1,40}\s+في\s+متجر\s+جو\s+ستور\s*\(\s*joe\s*store\s*\))/i;

export function isAutomatedSystemBroadcast(text: string): boolean {
  const sample = String(text || '').trim();
  if (!sample) return false;
  return AUTOMATED_SYSTEM_BROADCAST_RE.test(sample);
}

/**
 * Detects when an LLM mistakenly labels a `/product/...` page URL as a "cart link"
 * or fabricates a `/cart?c=...` token that does not match `validCartToken` (when provided).
 */
export function hasFakeCartLinkLabel(replyText: string, validCartToken?: string | null): boolean {
  const txt = String(replyText || '');
  if (!txt) return false;

  const cartTokens = Array.from(txt.matchAll(/\/cart\?c=([A-Za-z0-9_-]{4,})/gi)).map(m => m[1]);
  if (validCartToken !== undefined) {
    if (cartTokens.length > 0) {
      if (!validCartToken) return true;
      return cartTokens.some(tok => tok !== validCartToken);
    }
  } else if (cartTokens.some(tok => tok.length >= 8)) {
    return false;
  }

  const norm = normalizeForGuardrail(txt);
  const claimsCartLink = /(?:(?:رابط|لينك)\s+(?:ال)?(?:سله|سلتك|شراء|دفع|طلب|فاتوره)|(?:رابط|لينك)\s+مباشر\s+ل(?:ل)?سله|\b(?:cart|checkout)\s+link\b)/i.test(norm);
  return claimsCartLink && /\/product\//i.test(txt);
}
