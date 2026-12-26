import { PROVIDER_BASE_URLS, resolveActiveLlmTargets, type AiAgentConfig, type LlmProviderEntry } from './config.js';
import { fetchWithTimeout } from '../monitoring.js';
import { egyptianGovernorates, findAddressGovernorate } from '../../src/data/governorates.js';

export interface VoiceTranscriptionResult {
  ok: boolean;
  text: string;
  provider?: string;
  error?: string;
}

export interface VisionAnalysisResult {
  ok: boolean;
  summary: string;
  isReceipt: boolean;
  productQuery?: string;
  receiptData?: {
    provider?: string;
    amount?: string;
    reference?: string;
    date?: string;
    sender?: string;
  };
  error?: string;
}

/**
 * Transcribes WhatsApp voice notes (ogg/m4a/mp3) using Groq Whisper (ultra-fast, free tier,
 * high accuracy on colloquial Egyptian Arabic).
 */
export async function transcribeVoiceNote(params: {
  cfg: AiAgentConfig;
  base64: string;
  mimeType?: string;
}): Promise<VoiceTranscriptionResult> {
  const { cfg, base64, mimeType } = params;
  if (!cfg.groq_enabled || !cfg.groq_api_key) {
    return { ok: false, text: '', error: 'Groq Whisper غير مفعل أو بدون مفتاح API.' };
  }
  try {
    const buffer = Buffer.from(base64, 'base64');
    if (!buffer.length || buffer.length > 10 * 1024 * 1024) {
      return { ok: false, text: '', error: 'حجم التسجيل الصوتي غير مدعوم.' };
    }
    const cleanMime = (mimeType || 'audio/ogg').split(';')[0].trim();
    const ext = cleanMime.includes('m4a') || cleanMime.includes('mp4')
      ? 'm4a'
      : cleanMime.includes('mpeg') || cleanMime.includes('mp3')
        ? 'mp3'
        : cleanMime.includes('wav')
          ? 'wav'
          : 'ogg';

    const form = new FormData();
    const blob = new Blob([buffer], { type: cleanMime });
    form.append('file', blob, `voice.${ext}`);
    form.append('model', cfg.groq_whisper_model || 'whisper-large-v3-turbo');
    form.append('language', 'ar');
    form.append('response_format', 'json');
    form.append(
      'prompt',
      'محادثة عميل مع متجر إكسسوارات موبايلات وإلكترونيات في مصر (جو ستور): سماعة، ساعة ذكية، شاحن، كابل، باور بانك، كفر، اسكرينة، إنستاباي، فودافون كاش، أسيوط، القاهرة، الإسكندرية.'
    );

    const res = await fetchWithTimeout(
      'https://api.groq.com/openai/v1/audio/transcriptions',
      {
        method: 'POST',
        headers: {
          Authorization: `Bearer ${cfg.groq_api_key}`,
        },
        body: form,
      },
      18000
    );

    if (!res.ok) {
      const errBody = await res.text().catch(() => '');
      return { ok: false, text: '', error: `Groq HTTP ${res.status}: ${errBody.slice(0, 120)}` };
    }
    const data: any = await res.json();
    const text = String(data?.text || '').trim();
    return { ok: Boolean(text), text, provider: `groq:${cfg.groq_whisper_model}` };
  } catch (err: any) {
    return { ok: false, text: '', error: String(err?.message || 'فشل تفريغ الفويس') };
  }
}

/**
 * Analyzes an incoming WhatsApp image via OpenRouter Vision models:
 * - Detects payment transfer receipts (InstaPay / Vodafone Cash / bank slip) WITHOUT ever auto-confirming payment.
 * - Detects product photos / screenshots and extracts searchable model/brand/type keywords.
 */
export async function analyzeCustomerImage(params: {
  cfg: AiAgentConfig;
  base64: string;
  mimeType?: string;
  caption?: string;
}): Promise<VisionAnalysisResult> {
  const { cfg, base64, mimeType, caption } = params;
  const targets = resolveActiveLlmTargets(cfg, { requireVision: true });
  if (!targets.length) {
    return { ok: false, summary: '', isReceipt: false, error: 'لا يوجد مزود Vision/LLM نشط ومزود بمفتاح API.' };
  }

  const cleanMime = (mimeType || 'image/jpeg').split(';')[0].trim();
  const dataUrl = base64.startsWith('data:') ? base64 : `data:${cleanMime};base64,${base64}`;

  const instruction = `قم بتحليل الصورة المرسلة من عميل متجر إكسسوارات موبايلات (جو ستور في مصر) وأجب بصيغة JSON فقط بدون أي نص خارج JSON:
{
  "type": "product_photo" | "payment_receipt" | "other",
  "summary_ar": "وصف دقيق بالعربي لما في الصورة (اسم الموديل/الماركة/النوع/اللون لو منتج، أو تفاصيل التحويل لو إيصال)",
  "product_query": "كلمات بحث قصيرة إنجليزي أو عربي للبحث عن المنتج في الكتالوج (اتركها فارغة لو مش منتج)",
  "receipt": {
    "provider": "instapay | vodafone_cash | bank | unknown",
    "amount": "المبلغ فقط إن وجد",
    "reference": "رقم العملية/المرجع إن وجد",
    "date": "التاريخ والوقت إن وجد",
    "sender": "اسم أو رقم المحول إن وجد"
  }
}
${caption ? `تعليق العميل على الصورة: "${caption}"` : ''}`;

  let lastErr = '';
  for (const target of targets) {
    try {
      const headers: Record<string, string> = {
        'Content-Type': 'application/json',
        Authorization: `Bearer ${target.apiKey}`,
      };
      if (target.provider === 'openrouter') {
        headers['HTTP-Referer'] = cfg.store_public_url || 'https://joestore-eg.com';
        headers['X-Title'] = 'JOE Store WhatsApp AI Agent';
      }
      const res = await fetchWithTimeout(
        target.endpoint,
        {
          method: 'POST',
          headers,
          body: JSON.stringify({
            model: target.model,
            temperature: 0.1,
            max_tokens: 1500,
            messages: [
              {
                role: 'user',
                content: [
                  { type: 'text', text: instruction },
                  { type: 'image_url', image_url: { url: dataUrl } },
                ],
              },
            ],
          }),
        },
        20000
      );

      if (!res.ok) {
        lastErr = `${target.label} (${target.model}) HTTP ${res.status}`;
        continue;
      }
      const data: any = await res.json();
      const raw = String(data?.choices?.[0]?.message?.content || '').trim();
      const jsonMatch = raw.match(/\{[\s\S]*\}/);
      if (jsonMatch) {
        const parsed = JSON.parse(jsonMatch[0]);
        const isReceipt = parsed?.type === 'payment_receipt';
        return {
          ok: true,
          summary: String(parsed?.summary_ar || raw).trim(),
          isReceipt,
          productQuery: String(parsed?.product_query || '').trim() || undefined,
          receiptData: isReceipt && parsed?.receipt ? parsed.receipt : undefined,
        };
      }
      if (raw) {
        const isReceiptHeuristic = /(?:instapay|إنستاباي|فودافون\s*كاش|تحويل|إيصال|receipt|reference)/i.test(raw);
        return {
          ok: true,
          summary: raw.slice(0, 500),
          isReceipt: isReceiptHeuristic,
        };
      }
    } catch (err: any) {
      lastErr = `${target.label}: ${err?.message || 'err'}`;
    }
  }
  return { ok: false, summary: '', isReceipt: false, error: lastErr || 'تعذر تحليل الصورة حالياً.' };
}

/**
 * Resolves a WhatsApp Location Pin (name/address/coordinates) to an Egyptian governorate.
 */
export function resolveGovernorateFromLocation(location: {
  latitude?: number | null;
  longitude?: number | null;
  name?: string;
  address?: string;
}): { governorateId?: string; governorateName?: string; hintText: string } {
  const textCombined = [location?.name, location?.address].filter(Boolean).join(' ').trim();
  if (textCombined) {
    const direct = egyptianGovernorates.find(
      g => textCombined.includes(g.name_ar) || textCombined.toLowerCase().includes(g.name_en.toLowerCase())
    ) || findAddressGovernorate(textCombined, textCombined);
    if (direct) {
      return {
        governorateId: direct.id,
        governorateName: direct.name_ar,
        hintText: `الموقع المشارك: ${textCombined} (المحافظة: ${direct.name_ar})`,
      };
    }
  }

  // Approximate bounding centroids for key Egyptian governorates when only lat/lng is provided
  const lat = Number(location?.latitude);
  const lng = Number(location?.longitude);
  if (Number.isFinite(lat) && Number.isFinite(lng) && lat >= 21 && lat <= 32 && lng >= 24 && lng <= 37) {
    const centroids: Array<{ id: string; ar: string; lat: number; lng: number }> = [
      { id: 'cairo', ar: 'القاهرة', lat: 30.0444, lng: 31.2357 },
      { id: 'giza', ar: 'الجيزة', lat: 30.0131, lng: 31.2089 },
      { id: 'alexandria', ar: 'الإسكندرية', lat: 31.2001, lng: 29.9187 },
      { id: 'daqahlia', ar: 'الدقهلية', lat: 31.0409, lng: 31.3785 },
      { id: 'sharqia', ar: 'الشرقية', lat: 30.5877, lng: 31.502 },
      { id: 'qalyubia', ar: 'القليوبية', lat: 30.466, lng: 31.1852 },
      { id: 'gharbia', ar: 'الغربية', lat: 30.7865, lng: 31.0004 },
      { id: 'monufia', ar: 'المنوفية', lat: 30.5526, lng: 31.0101 },
      { id: 'beheira', ar: 'البحيرة', lat: 31.0364, lng: 30.4682 },
      { id: 'kafr_el_sheikh', ar: 'كفر الشيخ', lat: 31.1107, lng: 30.9388 },
      { id: 'damietta', ar: 'دمياط', lat: 31.4175, lng: 31.8144 },
      { id: 'port_said', ar: 'بورسعيد', lat: 31.2653, lng: 32.3019 },
      { id: 'ismailia', ar: 'الإسماعيلية', lat: 30.5965, lng: 32.2715 },
      { id: 'suez', ar: 'السويس', lat: 29.9668, lng: 32.5498 },
      { id: 'fayoum', ar: 'الفيوم', lat: 29.3084, lng: 30.8428 },
      { id: 'beni_suef', ar: 'بني سويف', lat: 29.0661, lng: 31.0994 },
      { id: 'minya', ar: 'المنيا', lat: 28.0871, lng: 30.7618 },
      { id: 'asyut', ar: 'أسيوط', lat: 27.181, lng: 31.1837 },
      { id: 'sohag', ar: 'سوهاج', lat: 26.5569, lng: 31.6948 },
      { id: 'qena', ar: 'قنا', lat: 26.1551, lng: 32.716 },
      { id: 'luxor', ar: 'الأقصر', lat: 25.6872, lng: 32.6396 },
      { id: 'aswan', ar: 'أسوان', lat: 24.0889, lng: 32.8998 },
      { id: 'red_sea', ar: 'البحر الأحمر', lat: 27.2579, lng: 33.8116 },
    ];
    let best = centroids[0];
    let bestDist = Infinity;
    for (const c of centroids) {
      const d = (lat - c.lat) ** 2 + (lng - c.lng) ** 2;
      if (d < bestDist) {
        bestDist = d;
        best = c;
      }
    }
    return {
      governorateId: best.id,
      governorateName: best.ar,
      hintText: `الموقع المشارك (${lat.toFixed(4)}, ${lng.toFixed(4)}) — أقرب محافظة: ${best.ar}`,
    };
  }
  return {
    hintText: textCombined ? `الموقع المشارك: ${textCombined}` : 'العميل شارك موقعه الجغرافي.',
  };
}

export async function testGroqConnection(cfg: AiAgentConfig): Promise<{ ok: boolean; message: string }> {
  if (!cfg.groq_api_key) return { ok: false, message: 'مفتاح Groq API غير مضاف بعد.' };
  try {
    const res = await fetchWithTimeout(
      'https://api.groq.com/openai/v1/models',
      { headers: { Authorization: `Bearer ${cfg.groq_api_key}` } },
      7000
    );
    if (!res.ok) return { ok: false, message: `Groq HTTP ${res.status}` };
    return { ok: true, message: 'تم الاتصال بـ Groq Whisper بنجاح ✅' };
  } catch (err: any) {
    return { ok: false, message: String(err?.message || 'تعذر الاتصال بـ Groq') };
  }
}

export async function testTavilyConnection(cfg: AiAgentConfig): Promise<{ ok: boolean; message: string }> {
  if (!cfg.tavily_api_key) return { ok: false, message: 'مفتاح Tavily API غير مضاف بعد.' };
  try {
    const res = await fetchWithTimeout(
      'https://api.tavily.com/search',
      {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({
          api_key: cfg.tavily_api_key,
          query: 'Oraimo FreePods specs',
          max_results: 1,
        }),
      },
      9000
    );
    if (!res.ok) return { ok: false, message: `Tavily HTTP ${res.status}` };
    return { ok: true, message: 'تم الاتصال بـ Tavily Web Search بنجاح ✅' };
  } catch (err: any) {
    return { ok: false, message: String(err?.message || 'تعذر الاتصال بـ Tavily') };
  }
}

export async function testOpenRouterConnection(cfg: AiAgentConfig): Promise<{ ok: boolean; message: string }> {
  if (!cfg.openrouter_api_key) return { ok: false, message: 'مفتاح OpenRouter API غير مضاف بعد.' };
  try {
    const res = await fetchWithTimeout(
      'https://openrouter.ai/api/v1/models',
      { headers: { Authorization: `Bearer ${cfg.openrouter_api_key}` } },
      7000
    );
    if (!res.ok) return { ok: false, message: `OpenRouter HTTP ${res.status}` };
    return { ok: true, message: 'تم الاتصال بـ OpenRouter بنجاح ✅' };
  } catch (err: any) {
    return { ok: false, message: String(err?.message || 'تعذر الاتصال بـ OpenRouter') };
  }
}

export async function testLlmProviderEntry(
  entry: LlmProviderEntry,
  storeUrl = 'https://joestore-eg.com'
): Promise<{ id: string; label: string; provider: string; model: string; ok: boolean; message: string }> {
  if (!entry.api_key) {
    return { id: entry.id, label: entry.label, provider: entry.provider, model: entry.model, ok: false, message: 'بدون مفتاح API' };
  }
  const baseUrl = entry.provider === 'custom'
    ? String(entry.base_url || '').trim().replace(/\/+$/, '')
    : (String(entry.base_url || '').trim().replace(/\/+$/, '') || PROVIDER_BASE_URLS[entry.provider]);
  if (!baseUrl) {
    return { id: entry.id, label: entry.label, provider: entry.provider, model: entry.model, ok: false, message: 'رابط Base URL غير صالح' };
  }
  try {
    const headers: Record<string, string> = {
      'Content-Type': 'application/json',
      Authorization: `Bearer ${entry.api_key}`,
    };
    if (entry.provider === 'openrouter') {
      headers['HTTP-Referer'] = storeUrl;
      headers['X-Title'] = 'JOE Store WhatsApp AI Agent';
    }
    const res = await fetchWithTimeout(
      `${baseUrl}/chat/completions`,
      {
        method: 'POST',
        headers,
        body: JSON.stringify({
          model: entry.model,
          messages: [{ role: 'user', content: 'ping' }],
          max_tokens: 5,
        }),
      },
      12000
    );
    if (!res.ok) {
      const err = await res.text().catch(() => '');
      return {
        id: entry.id,
        label: entry.label,
        provider: entry.provider,
        model: entry.model,
        ok: false,
        message: `HTTP ${res.status}: ${err.slice(0, 90)}`,
      };
    }
    return { id: entry.id, label: entry.label, provider: entry.provider, model: entry.model, ok: true, message: 'متصل ويعمل ✅' };
  } catch (err: any) {
    return {
      id: entry.id,
      label: entry.label,
      provider: entry.provider,
      model: entry.model,
      ok: false,
      message: String(err?.message || 'تعذر الاتصال').slice(0, 90),
    };
  }
}
