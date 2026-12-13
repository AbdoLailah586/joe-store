import React, { useEffect, useRef, useState } from 'react';
import { Megaphone, Copy, Check } from 'lucide-react';
import { normalizeMetaPixelId } from '../../utils/metaPixel';
import type { StoreSettings } from '../../types';

export const MarketingAdToolsCard: React.FC<{
  settings: StoreSettings;
  updateSettings: (partial: Partial<StoreSettings>) => void;
}> = ({ settings, updateSettings }) => {
  const origin = typeof window !== 'undefined' ? window.location.origin : 'https://www.joestore-eg.com';

  const [copiedKey, setCopiedKey] = useState('');
  const [draft, setDraft] = useState<Partial<StoreSettings>>({});
  const pendingRef = useRef<Partial<StoreSettings>>({});
  const timerRef = useRef<number | null>(null);

  const flushPending = () => {
    if (timerRef.current !== null) {
      window.clearTimeout(timerRef.current);
      timerRef.current = null;
    }
    const patch = pendingRef.current;
    if (Object.keys(patch).length > 0) {
      pendingRef.current = {};
      updateSettings(patch);
      setDraft({});
    }
  };

  const queuePatch = (patch: Partial<StoreSettings>) => {
    setDraft(prev => ({ ...prev, ...patch }));
    pendingRef.current = { ...pendingRef.current, ...patch };
    if (timerRef.current !== null) window.clearTimeout(timerRef.current);
    timerRef.current = window.setTimeout(flushPending, 600);
  };

  useEffect(() => () => flushPending(), []);

  const copyText = (key: string, text: string) => {
    navigator.clipboard?.writeText(text).catch(() => {});
    setCopiedKey(key);
    window.setTimeout(() => setCopiedKey(''), 2000);
  };

  const csvFeedUrl = `${origin}/meta-feed.csv`;
  const xmlFeedUrl = `${origin}/meta-feed.xml`;
  const pixelRaw = String(draft.meta_pixel_id ?? settings.meta_pixel_id ?? '');
  const pixelValid = !pixelRaw.trim() || Boolean(normalizeMetaPixelId(pixelRaw));

  return (
    <div className="space-y-4">
      <div className="p-6 rounded-3xl bg-white border border-slate-200 space-y-4 text-xs font-cairo">
        <div className="border-b border-slate-200 pb-3">
          <h3 className="font-bold text-base text-slate-900 flex items-center gap-2">
            <Megaphone className="w-5 h-5 text-amber-700" />
            <span>إعدادات Meta Pixel وكتالوج الإعلانات التلقائي (بدون Access Token)</span>
          </h3>
          <p className="text-[11px] text-slate-500 mt-0.5">
            أضف رقم Pixel ID (10-20 رقماً) لتفعيل تتبع أحداث المشتريات والسلة، واستخدم روابط الكتالوج لربط منتجات جو ستور بإعلانات Carousel وفيسبوك.
          </p>
        </div>

        <div className="grid grid-cols-1 sm:grid-cols-2 gap-4 items-center">
          <label className="space-y-1 font-bold text-slate-700">
            <span>رقم Meta Pixel ID</span>
            <input
              type="text"
              dir="ltr"
              data-testid="input-meta-pixel-id"
              value={draft.meta_pixel_id ?? settings.meta_pixel_id ?? ''}
              onChange={e => queuePatch({ meta_pixel_id: e.target.value })}
              onBlur={flushPending}
              placeholder="123456789012345"
              className={`w-full px-3 py-2 border rounded-xl bg-slate-50 font-mono ${!pixelValid ? 'border-rose-400' : 'border-slate-200'}`}
            />
            {!pixelValid && <span className="text-[11px] text-rose-600 block">أدخل رقم Pixel صحيح مكون من 10 إلى 20 رقم.</span>}
          </label>

          <label className="flex items-center gap-2.5 p-3 rounded-xl bg-slate-50 border border-slate-200 cursor-pointer font-bold">
            <input
              type="checkbox"
              checked={settings.meta_pixel_enabled !== false}
              onChange={e => updateSettings({ meta_pixel_enabled: e.target.checked })}
              className="accent-amber-600 w-4 h-4"
            />
            <span>تفعيل أحداث Pixel (PageView · ViewContent · AddToCart · InitiateCheckout · Purchase)</span>
          </label>
        </div>

        <div className="grid grid-cols-1 sm:grid-cols-2 gap-4 pt-2 border-t border-slate-100">
          <label className="space-y-1 font-bold text-slate-700">
            <span>معرّف Google Analytics 4 (Measurement ID)</span>
            <input
              type="text"
              dir="ltr"
              value={draft.ga4_measurement_id ?? settings.ga4_measurement_id ?? ''}
              onChange={e => queuePatch({ ga4_measurement_id: e.target.value })}
              onBlur={flushPending}
              placeholder="G-XXXXXXXXXX"
              className="w-full px-3 py-2 border border-slate-200 rounded-xl bg-slate-50 font-mono"
            />
            <span className="text-[11px] font-normal text-slate-500 block">يُفعل تتبع الزيارات وأحداث التجارة الإلكترونية تلقائياً في الخلفية فور زيارة المتجر.</span>
          </label>

          <label className="space-y-1 font-bold text-slate-700">
            <span>رمز التحقق من Google Search Console</span>
            <input
              type="text"
              dir="ltr"
              value={draft.gsc_verification_token ?? settings.gsc_verification_token ?? ''}
              onChange={e => queuePatch({ gsc_verification_token: e.target.value })}
              onBlur={flushPending}
              placeholder="google-site-verification token or <meta ...>"
              className="w-full px-3 py-2 border border-slate-200 rounded-xl bg-slate-50 font-mono"
            />
            <span className="text-[11px] font-normal text-slate-500 block">
              يُحقن تلقائياً داخل الترويسة — رابط خريطة الموقع: <span dir="ltr" className="font-mono text-amber-700">{`${origin}/sitemap.xml`}</span>
            </span>
          </label>

          <label className="sm:col-span-2 space-y-1 font-bold text-slate-700">
            <span>رمز توثيق النطاق في Meta Business (facebook-domain-verification)</span>
            <input
              type="text"
              dir="ltr"
              value={draft.meta_domain_verification_token ?? settings.meta_domain_verification_token ?? ''}
              onChange={e => queuePatch({ meta_domain_verification_token: e.target.value })}
              onBlur={flushPending}
              placeholder="domain verification meta tag content token"
              className="w-full px-3 py-2 border border-slate-200 rounded-xl bg-slate-50 font-mono"
            />
            <span className="text-[11px] font-normal text-slate-500 block">يُستخدم عند طلب Meta توثيق ملكية الدومين داخل Business Manager.</span>
          </label>

          <label className="sm:col-span-2 flex items-center gap-2.5 p-3 rounded-xl bg-emerald-50/70 border border-emerald-200 cursor-pointer font-bold text-emerald-950">
            <input
              type="checkbox"
              checked={settings.meta_capi_enabled !== false}
              onChange={e => updateSettings({ meta_capi_enabled: e.target.checked })}
              className="accent-emerald-600 w-4 h-4"
            />
            <span>تفعيل Meta Conversions API (Server-Side Purchase Tracking) — يتطلب ضبط META_CAPI_ACCESS_TOKEN في Vercel Env</span>
          </label>
        </div>

        <div className="bg-amber-50 border border-amber-200 rounded-2xl p-4 space-y-2.5">
          <p className="font-bold text-slate-900">روابط كتالوج المنتجات التلقائي (CSV / XML):</p>
          <div className="grid grid-cols-1 md:grid-cols-2 gap-3">
            <div className="bg-white border border-slate-200 rounded-xl p-2.5 flex items-center justify-between gap-2">
              <div className="min-w-0">
                <p className="text-[10px] font-bold text-slate-500">Meta Catalog CSV Feed</p>
                <p dir="ltr" className="font-mono text-[11px] text-slate-900 truncate">{csvFeedUrl}</p>
              </div>
              <button
                type="button"
                onClick={() => copyText('csv', csvFeedUrl)}
                className="px-3 py-1.5 rounded-lg bg-amber-500 text-black font-bold shrink-0 flex items-center gap-1"
              >
                {copiedKey === 'csv' ? <Check className="w-3.5 h-3.5" /> : <Copy className="w-3.5 h-3.5" />}
                <span>{copiedKey === 'csv' ? 'تم النسخ' : 'نسخ'}</span>
              </button>
            </div>
            <div className="bg-white border border-slate-200 rounded-xl p-2.5 flex items-center justify-between gap-2">
              <div className="min-w-0">
                <p className="text-[10px] font-bold text-slate-500">Meta / Google Shopping XML Feed</p>
                <p dir="ltr" className="font-mono text-[11px] text-slate-900 truncate">{xmlFeedUrl}</p>
              </div>
              <button
                type="button"
                onClick={() => copyText('xml', xmlFeedUrl)}
                className="px-3 py-1.5 rounded-lg bg-slate-900 text-white font-bold shrink-0 flex items-center gap-1"
              >
                {copiedKey === 'xml' ? <Check className="w-3.5 h-3.5" /> : <Copy className="w-3.5 h-3.5" />}
                <span>{copiedKey === 'xml' ? 'تم النسخ' : 'نسخ'}</span>
              </button>
            </div>
          </div>
        </div>

        <div className="p-3.5 rounded-2xl bg-emerald-50/70 border border-emerald-200 text-[11px] text-emerald-900 font-semibold">
          ✓ يتم التعرف تلقائياً (Auto-detect) على مصدر زيارات الإعلانات (Facebook · Instagram · TikTok · Google Ads) داخل سجلات الزوار دون الحاجة لروابط مخصصة.
        </div>
      </div>
    </div>
  );
};
