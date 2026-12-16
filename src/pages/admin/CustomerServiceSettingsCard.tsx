import React, { useEffect, useState } from 'react';
import { PhoneCall, MapPin, Clock, Check, AlertCircle, Save, RefreshCw, MessageCircle, Mail } from 'lucide-react';
import { StoreSettings } from '../../types';

interface CustomerServiceSettingsCardProps {
  settings: StoreSettings;
  updateSettings: (partial: Partial<StoreSettings>) => Promise<boolean>;
}

function toEgyptianWhatsApp(phone: string): string {
  const digits = String(phone || '').replace(/\D/g, '');
  if (!digits) return '';
  if (digits.startsWith('20')) return digits;
  if (digits.startsWith('0')) return `2${digits}`;
  return digits;
}

export const CustomerServiceSettingsCard: React.FC<CustomerServiceSettingsCardProps> = ({
  settings,
  updateSettings,
}) => {
  const [phone, setPhone] = useState(settings.store_phone || '');
  const [whatsapp, setWhatsapp] = useState(settings.store_whatsapp || '');
  const [contactEmail, setContactEmail] = useState(
    settings.store_email || 'abdolailah586@gmail.com'
  );
  const [mapsUrl, setMapsUrl] = useState(
    settings.store_maps_url || 'https://maps.app.goo.gl/3zBufAuroNUgESUF8'
  );
  const [addressAr, setAddressAr] = useState(settings.store_address_ar || '');
  const [workingHoursAr, setWorkingHoursAr] = useState(settings.working_hours_ar || '');
  const [syncAllChannels, setSyncAllChannels] = useState(true);

  const [saving, setSaving] = useState(false);
  const [feedback, setFeedback] = useState<{ type: 'ok' | 'err'; text: string } | null>(null);

  useEffect(() => {
    setPhone(settings.store_phone || '');
    setWhatsapp(settings.store_whatsapp || '');
    setContactEmail(settings.store_email || 'abdolailah586@gmail.com');
    setMapsUrl(settings.store_maps_url || 'https://maps.app.goo.gl/3zBufAuroNUgESUF8');
    setAddressAr(settings.store_address_ar || '');
    setWorkingHoursAr(settings.working_hours_ar || '');
  }, [
    settings.store_phone,
    settings.store_whatsapp,
    settings.store_email,
    settings.store_maps_url,
    settings.store_address_ar,
    settings.working_hours_ar,
  ]);

  const handleSave = async (e: React.FormEvent) => {
    e.preventDefault();
    const cleanPhone = phone.trim();
    if (!cleanPhone || cleanPhone.replace(/\D/g, '').length < 5) {
      setFeedback({ type: 'err', text: 'اكتب رقم خدمة عملاء صحيحاً أولاً.' });
      return;
    }
    const cleanEmail = contactEmail.trim();
    if (
      !cleanEmail ||
      cleanEmail.length < 5 ||
      cleanEmail.length > 254 ||
      !/^[^\s@<>()[\]\\,;:"']+@[^\s@<>()[\]\\,;:"']+\.[^\s@<>()[\]\\,;:"']{2,}$/.test(cleanEmail)
    ) {
      setFeedback({ type: 'err', text: 'اكتب بريداً إلكترونياً صحيحاً للتواصل أولاً.' });
      return;
    }

    setSaving(true);
    setFeedback(null);
    const derivedWa = toEgyptianWhatsApp(cleanPhone);
    const nextWhatsApp = syncAllChannels && derivedWa ? derivedWa : whatsapp.trim();

    const patch: Partial<StoreSettings> = {
      store_phone: cleanPhone,
      store_whatsapp: nextWhatsApp || settings.store_whatsapp,
      store_email: cleanEmail,
      store_maps_url: mapsUrl.trim() || 'https://maps.app.goo.gl/3zBufAuroNUgESUF8',
      store_address_ar: addressAr.trim() || settings.store_address_ar,
      working_hours_ar: workingHoursAr.trim() || settings.working_hours_ar,
    };

    if (syncAllChannels) {
      patch.email_support_phone = cleanPhone;
    }

    const ok = await updateSettings(patch);
    setSaving(false);

    if (ok) {
      setFeedback({
        type: 'ok',
        text: 'تم حفظ بيانات التواصل (رقم الهاتف والبريد الإلكتروني وبيانات الفرع) وتطبيقها فوراً في الفوتر وصفحات السياسات والهيدر والموقع بالكامل.',
      });
    } else {
      setFeedback({
        type: 'err',
        text: 'تعذر حفظ التعديلات على الخادم. تأكد من اتصالك بالإنترنت وصلاحية حسابك.',
      });
    }
  };

  return (
    <form
      onSubmit={handleSave}
      className="p-6 rounded-3xl bg-gradient-to-br from-amber-50 via-white to-white border-2 border-amber-400/60 shadow-sm space-y-5 font-cairo"
    >
      <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-3 border-b border-amber-200/80 pb-4">
        <div className="flex items-start gap-3">
          <div className="w-11 h-11 rounded-2xl bg-slate-900 text-amber-400 flex items-center justify-center shrink-0">
            <PhoneCall className="w-5 h-5" />
          </div>
          <div>
            <h3 className="font-black text-base text-slate-900">
              بيانات التواصل وخدمة العملاء ولوكيشن الفرع (يسمّع في الموقع بالكامل)
            </h3>
            <p className="text-xs text-slate-600 mt-0.5">
              أي تعديل تحفظه هنا يتحدث تلقائياً في الفوتر، الشريط العلوي، صفحات السياسات، صفحة تواصل معنا، الشيك أوت، الفواتير، ورسائل البريد.
            </p>
          </div>
        </div>
        <div className="flex flex-wrap items-center gap-2 self-start sm:self-center">
          <span className="inline-flex items-center gap-1.5 px-3 py-1 rounded-full bg-amber-500/15 text-amber-900 text-[11px] font-black">
            الرقم الظاهر حالياً: <span dir="ltr" className="font-mono">{settings.store_phone || 'غير محدد'}</span>
          </span>
          <span className="inline-flex items-center gap-1.5 px-3 py-1 rounded-full bg-slate-900/10 text-slate-900 text-[11px] font-black">
            بريد التواصل: <span dir="ltr" className="font-mono">{settings.store_email || 'abdolailah586@gmail.com'}</span>
          </span>
        </div>
      </div>

      <div className="grid grid-cols-1 sm:grid-cols-2 gap-4 text-xs">
        <div>
          <label className="block font-bold text-slate-800 mb-1.5">
            رقم خدمة العملاء الأساسي (الفوتر والاتصال المباشر): *
          </label>
          <input
            type="text"
            dir="ltr"
            value={phone}
            onChange={(e) => {
              const val = e.target.value;
              setPhone(val);
              if (syncAllChannels) {
                const wa = toEgyptianWhatsApp(val);
                if (wa) setWhatsapp(wa);
              }
            }}
            placeholder="01554826209"
            className="w-full bg-white border-2 border-amber-300 focus:border-slate-900 rounded-xl px-4 py-2.5 text-slate-900 font-mono text-sm font-bold focus:outline-none"
          />
        </div>

        <div>
          <label className="flex items-center gap-1.5 font-bold text-slate-800 mb-1.5">
            <MessageCircle className="w-3.5 h-3.5 text-emerald-700" />
            <span>رقم الواتساب الرسمي (بالكود الدولي بدون +):</span>
          </label>
          <input
            type="text"
            dir="ltr"
            value={whatsapp}
            disabled={syncAllChannels}
            onChange={(e) => setWhatsapp(e.target.value)}
            placeholder="201554826209"
            className="w-full bg-white disabled:bg-slate-100 disabled:text-slate-600 border border-slate-200 rounded-xl px-4 py-2.5 text-slate-900 font-mono text-sm focus:outline-none focus:border-amber-400"
          />
        </div>

        <div className="sm:col-span-2">
          <label className="flex items-center gap-2 p-3 rounded-2xl bg-slate-900/5 border border-slate-200 cursor-pointer text-slate-800 font-bold">
            <input
              type="checkbox"
              checked={syncAllChannels}
              onChange={(e) => {
                const checked = e.target.checked;
                setSyncAllChannels(checked);
                if (checked) {
                  const wa = toEgyptianWhatsApp(phone);
                  if (wa) setWhatsapp(wa);
                }
              }}
              className="accent-slate-900 w-4 h-4 rounded"
            />
            <span>
              تطبيق رقم خدمة العملاء تلقائياً على الواتساب ورقم الدعم في إيميلات الطلبات والـ OTP حتى لا يظهر أي رقم قديم في أي مكان
            </span>
          </label>
        </div>

        <div className="sm:col-span-2">
          <label htmlFor="admin-store-contact-email" className="flex items-center gap-1.5 font-bold text-slate-800 mb-1.5">
            <Mail className="w-3.5 h-3.5 text-amber-700" />
            <span>البريد الإلكتروني للتواصل الرسمي (الفوتر وصفحات السياسات وتواصل معنا): *</span>
          </label>
          <input
            id="admin-store-contact-email"
            type="email"
            dir="ltr"
            value={contactEmail}
            onChange={(e) => setContactEmail(e.target.value)}
            placeholder="abdolailah586@gmail.com"
            className="w-full bg-white border-2 border-amber-300 focus:border-slate-900 rounded-xl px-4 py-2.5 text-slate-900 font-mono text-sm font-bold focus:outline-none"
          />
          <p className="text-[11px] text-slate-500 mt-1">
            يظهر في معلومات التواصل بالفوتر وفي صفحات السياسات (الشروط والأحكام، الخصوصية، الاسترجاع، الشحن) ويمكنك تغييره في أي وقت.
          </p>
        </div>

        <div className="sm:col-span-2">
          <label className="flex items-center gap-1.5 font-bold text-slate-800 mb-1.5">
            <MapPin className="w-3.5 h-3.5 text-amber-700" />
            <span>رابط موقع الفرع الرئيسي على خرائط جوجل (Google Maps URL):</span>
          </label>
          <input
            type="url"
            dir="ltr"
            value={mapsUrl}
            onChange={(e) => setMapsUrl(e.target.value)}
            placeholder="https://maps.app.goo.gl/3zBufAuroNUgESUF8"
            className="w-full bg-white border border-slate-200 rounded-xl px-4 py-2.5 text-slate-900 font-mono text-xs focus:outline-none focus:border-amber-400"
          />
        </div>

        <div>
          <label className="block font-bold text-slate-800 mb-1.5">عنوان الفرع (بالعربي):</label>
          <input
            type="text"
            value={addressAr}
            onChange={(e) => setAddressAr(e.target.value)}
            placeholder="المنصورة - شارع الإمام محمد عبده - ناصية آمون"
            className="w-full bg-white border border-slate-200 rounded-xl px-4 py-2.5 text-slate-900"
          />
        </div>

        <div>
          <label className="flex items-center gap-1.5 font-bold text-slate-800 mb-1.5">
            <Clock className="w-3.5 h-3.5 text-slate-600" />
            <span>مواعيد العمل بالفرع:</span>
          </label>
          <input
            type="text"
            value={workingHoursAr}
            onChange={(e) => setWorkingHoursAr(e.target.value)}
            placeholder="يومياً من 12 ظهراً حتى 12 منتصف الليل"
            className="w-full bg-white border border-slate-200 rounded-xl px-4 py-2.5 text-slate-900"
          />
        </div>
      </div>

      {feedback && (
        <div
          className={`p-3 rounded-2xl text-xs font-bold flex items-center gap-2 ${
            feedback.type === 'ok'
              ? 'bg-emerald-50 text-emerald-800 border border-emerald-200'
              : 'bg-rose-50 text-rose-800 border border-rose-200'
          }`}
        >
          {feedback.type === 'ok' ? (
            <Check className="w-4 h-4 shrink-0" />
          ) : (
            <AlertCircle className="w-4 h-4 shrink-0" />
          )}
          <span>{feedback.text}</span>
        </div>
      )}

      <div className="flex justify-end">
        <button
          type="submit"
          disabled={saving}
          className="px-5 py-2.5 rounded-xl bg-slate-900 hover:bg-slate-800 disabled:opacity-60 text-amber-400 font-black text-xs inline-flex items-center gap-2 shadow-sm transition-all"
        >
          {saving ? <RefreshCw className="w-4 h-4 animate-spin" /> : <Save className="w-4 h-4" />}
          <span>{saving ? 'جاري الحفظ...' : 'حفظ بيانات التواصل وتطبيقها بالموقع'}</span>
        </button>
      </div>
    </form>
  );
};
