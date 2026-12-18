import React, { useEffect } from 'react';
import { X, ShieldCheck, FileText, Truck, Lock, Mail, Phone } from 'lucide-react';
import { useLanguage } from '../context/LanguageContext';
import { useStore } from '../context/StoreContext';
import type { PolicyKey } from '../utils/policyDefaults';

export type PolicyType = 'warranty' | 'privacy' | 'terms' | 'shipping' | null;

interface PolicyModalProps {
  policy: PolicyType;
  onClose: () => void;
}

export const PolicyModal: React.FC<PolicyModalProps> = ({ policy, onClose }) => {
  const { language } = useLanguage();
  const { settings } = useStore();

  useEffect(() => {
    if (!policy) return;
    const handleKeyDown = (e: KeyboardEvent) => {
      if (e.key === 'Escape') onClose();
    };
    window.addEventListener('keydown', handleKeyDown);
    return () => window.removeEventListener('keydown', handleKeyDown);
  }, [policy, onClose]);

  if (!policy) return null;

  const content = {
    warranty: {
      title_ar: 'سياسة الضمان والاستبدال المعتمدة - متجر جو ستور',
      title_en: 'Official Warranty & Replacement Policy - JOE Store',
      icon: <ShieldCheck className="w-8 h-8 text-amber-700" />,
      text_ar: `
*ضمان متجر جو ستور (المنصورة):*

1. **حق الفحص والمعاينة قبل الدفع:**
   يحق للعميل عند الاستلام فحص الجهاز بالكامل مع مندوب التوصيل، والتأكد من مطابقة نسبة البطارية المعلنة وسلامة الشاشة والكاميرات وحساس Face ID قبل دفع قيمة الطلب.

2. **فترة الاستبدال (14 يوماً):**
   يحق للعميل استبدال الجهاز خلال 14 يوماً من تاريخ الشراء في حال ظهور أي عيب صناعة أو خلل وظيفي لم يذكر في تقرير الفحص.

3. **ضمان الصيانة المعتمد (6 أشهر للأجهزة كسر زيرو / سنة للأجهزة الجديدة):**
   - يشمل إصلاح أو استبدال القطع المتضررة بعيوب صناعية بقطع أصلية 100%.
   - لا يشمل الضمان حوادث الكسر الناتجة عن السقوط أو سوء الاستخدام أو تعرض الجهاز للغمر في السوائل.

4. **صحة البطارية:**
   نضمن أن نسبة البطارية المعلنة في المتجر أصلية ومطابقة بنسبة 100% لقراءة فحص أجهزة Apple المعتمدة دون أي تعديل برمجي.
      `,
      text_en: `
*JOE Store Official Warranty Guarantee:*

1. **Inspection Before Payment:**
   Customers have the full right to thoroughly inspect the smartphone, battery percentage, Face ID, and cameras with the delivery courier before making any payment.

2. **14-Day Replacement Policy:**
   Eligible for immediate device replacement within 14 days if any hardware manufacturer defect arises.

3. **Maintenance Warranty (6 Months Mint / 1 Year Sealed):**
   Includes genuine parts maintenance at our Mansoura flagship branch. Does not cover accidental physical drops or liquid damage.
      `
    },
    privacy: {
      title_ar: 'سياسة الخصوصية وأمان البيانات - جو ستور',
      title_en: 'Privacy & Data Protection Policy - JOE Store',
      icon: <Lock className="w-8 h-8 text-emerald-700" />,
      text_ar: `
*خصوصيتك وأمان بياناتك أولويتنا:*

1. **جمع واستخدام البيانات:**
   يتم جمع الاسم ورقم الهاتف ورقم الواتساب والعنوان فقط لأغراض تجهيز وتوصيل الشحنة، وإرسال فواتير الشراء وتحديثات التتبع الآلية عبر واتساب.

2. **سرية المعلومات:**
   نلتزم بعدم بيع أو مشاركة بياناتك الشخصية مع أي طرف ثالث لأغراض إعلانية غير مصرح بها.

3. **إشعارات الواتساب:**
   رسائل الواتساب الصادرة من متجر جو ستور تقتصر فقط على تفاصيل طلبك الفعلي، ومتابعة شركة الشحن، وطلب تقييم الجودة بعد الاستلام.
      `,
      text_en: `
*Your Privacy & Security:*

1. **Information Collection:**
   We collect customer name, phone number, WhatsApp, and delivery address strictly to process orders and dispatch automated WhatsApp tracking receipts.

2. **No Data Sharing:**
   Your personal data is never sold or disclosed to unauthorized third-party advertisers.
      `
    },
    terms: {
      title_ar: 'الشروط والأحكام - متجر جو ستور',
      title_en: 'Terms & Conditions - JOE Store',
      icon: <FileText className="w-8 h-8 text-blue-700" />,
      text_ar: `
*الشروط والأحكام العامة للطلب:*

1. **الأسعار وتوافر المخزون:**
   جميع الأسعار المعروضة بالجنيه المصري (EGP) وتخضع للتحديث وفقاً لحركة السوق وتوافر الأجهزة في فرعنا بالمنصورة.

2. **تأكيد الطلب:**
   يعد الطلب مؤكداً فور استلام رسالة الواتساب الآلية بنجاح، ويتم التواصل هاتفياً في حال الحاجة لتأكيد علامة مميزة لعنوان التسليم.

3. **إلغاء الطلب:**
   يمكن للعميل إلغاء الطلب مجاناً قبل خروج الشحنة مع مندوب التوصيل عبر الرد على رسالة الواتساب أو التواصل مع خدمة العملاء.
      `,
      text_en: `
*General Ordering Terms:*

1. **Pricing & Currency:**
   All product prices are quoted in Egyptian Pounds (EGP) and reflect current live inventory.

2. **Order Confirmation:**
   Orders are officially registered upon generation of your order number and dispatch of the automated WhatsApp notification.
      `
    },
    shipping: {
      title_ar: 'سياسة الشحن ومواعيد التوصيل - جو ستور',
      title_en: 'Shipping & Delivery Policy - JOE Store',
      icon: <Truck className="w-8 h-8 text-purple-700" />,
      text_ar: `
*مواعيد ورسوم الشحن والتوصيل:*

1. **محافظة الدقهلية والمنصورة:**
   - توصيل فوري في نفس اليوم خلال (3 - 6 ساعات) داخل المنصورة وطلخا والقرى المجاورة.
   - رسوم التوصيل: 35 ج.م (أو شحن مجاني للطلبات فوق 2500 ج.م).

2. **القاهرة، الجيزة، والإسكندرية:**
   - شحن سريع خلال 24 إلى 48 ساعة حتى باب المنزل.
   - رسوم الشحن: 55 - 60 ج.م.

3. **محافظات الدلتا والقناة والصعيد:**
   - شحن آمن مع شركات شحن متخصصة خلال 48 إلى 72 ساعة.
      `,
      text_en: `
*Delivery Timelines & Rates across Egypt:*

1. **Mansoura & Dakahlia:**
   Same-day instant express delivery within 3-6 hours. Default fee: 35 EGP (or Free for orders above 2,500 EGP).

2. **Cairo, Giza & Alexandria:**
   Delivered within 24 to 48 hours directly to your doorstep.

3. **Delta, Canal & Upper Egypt:**
   Secured shipping with specialized couriers in 48-72 hours.
      `
    }
  }[policy];

  const mappedKey: PolicyKey = policy === 'warranty' ? 'refund' : policy;
  const customDoc = settings?.policy_pages?.[mappedKey];
  const contactEmail = String(settings?.store_email || '').trim() || 'abdolailah586@gmail.com';
  const contactPhone = String(settings?.store_phone || '').trim() || '01554826209';
  const displayTitle =
    language === 'ar' && customDoc?.heading?.trim()
      ? customDoc.heading.trim()
      : language === 'ar'
        ? content.title_ar
        : content.title_en;
  const displayBody =
    language === 'ar' && customDoc?.body?.trim()
      ? [customDoc.intro?.trim(), customDoc.body.trim()].filter(Boolean).join('\n\n')
      : language === 'ar'
        ? content.text_ar
        : content.text_en;

  const ar = language === 'ar';
  return (
    <div className="fixed inset-0 z-50 overflow-y-auto bg-black/85 backdrop-blur-md flex items-center justify-center p-4">
      <div
        onClick={(e) => e.stopPropagation()}
        className="relative w-full max-w-2xl bg-white border border-amber-500/40 rounded-3xl shadow-2xl p-6 sm:p-8 text-slate-900 font-cairo space-y-5 animate-in fade-in zoom-in-95 duration-200"
      >
        <button
          aria-label={ar ? 'إغلاق' : 'Close'} onClick={onClose}
          className={`absolute top-5 ${ar ? 'left-5' : 'right-5'} p-1.5 rounded-xl bg-slate-100 hover:bg-slate-200 text-slate-600 hover:text-slate-900`}
        >
          <X className="w-5 h-5" />
        </button>

        <div className="flex items-center gap-3 border-b border-slate-200 pb-4">
          <div className="p-3 rounded-2xl bg-slate-100 border border-slate-200 flex-shrink-0">
            {content.icon}
          </div>
          <div>
            <h2 className="text-lg font-bold text-slate-900 leading-snug">
              {displayTitle}
            </h2>
            <p className="text-xs text-amber-700 font-semibold mt-0.5">
              {ar ? 'متجر JOE Store - المنصورة' : 'JOE Store - El Mansoura Branch'}
            </p>
          </div>
        </div>

        <div className="text-xs text-slate-600 leading-relaxed max-h-[60vh] overflow-y-auto whitespace-pre-wrap pr-1 space-y-2">
          {displayBody}
        </div>

        <div className="pt-4 border-t border-slate-200 flex flex-wrap items-center justify-between gap-3">
          <div className="flex flex-wrap items-center gap-x-4 gap-y-1 text-xs text-slate-600">
            <a
              href={`mailto:${contactEmail}`}
              className="inline-flex items-center gap-1.5 font-bold text-slate-800 hover:text-amber-700"
            >
              <Mail className="w-3.5 h-3.5 text-amber-700 shrink-0" />
              <span dir="ltr" className="font-mono break-all">{contactEmail}</span>
            </a>
            <a
              href={`tel:${contactPhone}`}
              className="inline-flex items-center gap-1.5 font-bold text-slate-800 hover:text-amber-700"
            >
              <Phone className="w-3.5 h-3.5 text-amber-700 shrink-0" />
              <span dir="ltr" className="font-mono">{contactPhone}</span>
            </a>
          </div>
          <button
            aria-label={ar ? 'إغلاق' : 'Close'} onClick={onClose}
            className="px-6 py-2.5 rounded-xl bg-amber-500 hover:bg-amber-400 text-black font-extrabold text-xs shadow-glow-gold transition-all"
          >
            {ar ? 'إغلاق' : 'Close'}
          </button>
        </div>
      </div>
    </div>
  );
};
