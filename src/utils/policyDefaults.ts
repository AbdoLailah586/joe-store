export type PolicyKey = 'terms' | 'privacy' | 'refund' | 'shipping';

export interface PolicyDocContent {
  heading: string;
  intro: string;
  body: string;
}

export type PolicyPagesSettings = Partial<Record<PolicyKey, Partial<PolicyDocContent>>>;

export const POLICY_META: Record<
  PolicyKey,
  { tabLabel: string; tabLabelEn: string; defaultHeading: string; defaultHeadingEn: string }
> = {
  terms: {
    tabLabel: 'الشروط والأحكام',
    tabLabelEn: 'Terms & Conditions',
    defaultHeading: 'شروط وأحكام استخدام المتجر - جو ستور',
    defaultHeadingEn: 'Store Terms & Conditions - JOE Store'
  },
  privacy: {
    tabLabel: 'سياسة الخصوصية',
    tabLabelEn: 'Privacy Policy',
    defaultHeading: 'سياسة الخصوصية وحماية البيانات - جو ستور',
    defaultHeadingEn: 'Privacy & Data Protection Policy - JOE Store'
  },
  refund: {
    tabLabel: 'الاستبدال والاسترجاع والضمان',
    tabLabelEn: 'Warranty, Exchange & Returns',
    defaultHeading: 'سياسة الضمان والاستبدال والاسترجاع - جو ستور',
    defaultHeadingEn: 'Warranty, Replacement & Return Policy - JOE Store'
  },
  shipping: {
    tabLabel: 'الشحن والتوصيل',
    tabLabelEn: 'Shipping & Delivery',
    defaultHeading: 'سياسة الشحن ومواعيد التوصيل - جو ستور',
    defaultHeadingEn: 'Shipping & Delivery Schedule Policy - JOE Store'
  }
};

export function getPolicyTabLabel(key: PolicyKey, language: string = 'ar'): string {
  const meta = POLICY_META[key];
  return language === 'en' ? meta.tabLabelEn : meta.tabLabel;
}

export function getDefaultPolicyDoc(
  key: PolicyKey,
  options?: { storeName?: string; freeThreshold?: string; language?: string }
): PolicyDocContent {
  const en = options?.language === 'en';
  const storeName = options?.storeName || (en ? 'JOE Store' : 'جو ستور - JOE Store');
  const freeThreshold = options?.freeThreshold || (en ? '2500 EGP' : '2500 ج.م');

  if (en) {
    if (key === 'terms') {
      return {
        heading: POLICY_META.terms.defaultHeadingEn,
        intro: `Welcome to ${storeName}. By using our website or placing an order, you agree to the following terms and conditions that protect both customer and store rights.`,
        body: [
          '### 1. Age Eligibility & Guardian Consent',
          '- Users must be 18 years or older to complete purchases or register an independent account, or obtain explicit legal guardian consent and supervision before submitting an order.',
          '',
          '### 2. Accurate Order & Contact Information',
          '- Accurate contact information (name, phone number, WhatsApp number, and detailed delivery address or GPS location) must be provided to ensure prompt delivery and warranty activation.',
          '- Users are responsible for maintaining account confidentiality and may edit, export, or delete their account data at any time from their Profile page.',
          '',
          '### 3. Pricing, Warranty & Electronic Invoices',
          '- All prices are listed in Egyptian Pounds (EGP). Final order totals, shipping fees, and coupon discounts are validated server-side with an electronic invoice containing a serial number and QR verification code.',
          '- Customers may cancel orders free of charge before handover to the shipping carrier via their account or WhatsApp customer support.'
        ].join('\n')
      };
    }

    if (key === 'privacy') {
      return {
        heading: POLICY_META.privacy.defaultHeadingEn,
        intro: `At ${storeName}, we respect your privacy and are committed to safeguarding your personal data, explaining retention periods, and upholding your full legal rights.`,
        body: [
          '### 1. Data We Collect & Processing Partners',
          '- Order & delivery details: full name, phone and WhatsApp numbers, email address, street address, and optional map coordinates.',
          '- Online card payments are processed via licensed payment gateways (e.g., Paymob / Kashier) without storing card numbers. Analytics tools (GA4 / Meta Pixel) activate only after your explicit consent via the cookie banner.',
          '',
          '### 2. Data Retention & AI Commitment',
          '- Order and invoice records are retained as legally required (up to 5 years), account data stays active while your account remains open, and temporary session logs are purged periodically.',
          '- Zero AI training pledge: your personal data or chats are never used to train external AI models without separate explicit consent, which you can revoke at any time.',
          '',
          '### 3. Your Rights (DSAR) & 48-Hour Breach Reporting',
          '- From your Profile page, you can export a full JSON copy of your data, opt out of marketing notifications in one click, or request full deletion and anonymization.',
          '- We investigate and document any suspected data breach within 48 hours; you can submit an immediate security report using the form at the bottom of this page.'
        ].join('\n')
      };
    }

    if (key === 'refund') {
      return {
        heading: POLICY_META.refund.defaultHeadingEn,
        intro: `${storeName} is committed to providing 100% genuine, inspected products with inspect-before-paying privileges and verified warranty coverage.`,
        body: [
          '### 1. Inspection Before Payment & 14-Day Exchange',
          '- Customers have the right to inspect the device, battery health, cameras, and Face ID with the courier prior to payment.',
          '- Manufacturing defects not caused by misuse, physical breakage, or liquid damage qualify for exchange within 14 days of delivery.',
          '',
          '### 2. Certified Warranty Period',
          '- Includes the warranty period stated per product invoice (6 months for Mint pre-owned devices and 12 months for brand-new sealed devices where specified).'
        ].join('\n')
      };
    }

    return {
      heading: POLICY_META.shipping.defaultHeadingEn,
      intro: `${storeName} ships orders across all Egyptian governorates swiftly and safely from our main branch in El Mansoura.`,
      body: [
        '### 1. Delivery Times & Shipping Fees',
        `- El Mansoura & Dakahlia: Same-day delivery (3 to 6 hours). Free shipping on qualifying orders starting from ${freeThreshold}.`,
        '- Cairo, Giza & Alexandria: Delivery within 24 - 48 hours; all other Egyptian governorates within 48 - 72 hours.'
      ].join('\n')
    };
  }

  if (key === 'terms') {
    return {
      heading: POLICY_META.terms.defaultHeading,
      intro: `مرحباً بك في متجر ${storeName}. استخدامك للموقع أو إتمام أي طلب يعني موافقتك على الشروط والأحكام التالية لحماية حقوق العميل والمتجر.`,
      body: [
        '### 1. الأهلية العمرية وموافقة ولي الأمر',
        '- يشترط أن يكون عمر المستخدم 18 عاماً فأكثر لإتمام الشراء أو إنشاء حساب مستقل، أو وجود موافقة وإشراف ولي الأمر القانوني قبل تسجيل أي طلب.',
        '',
        '### 2. صحة بيانات الطلب والتواصل',
        '- يجب تسجيل بيانات تواصل صحيحة (الاسم، الهاتف، الواتساب، وعنوان التوصيل أو موقع GPS) لضمان سرعة الشحن وتفعيل الضمان.',
        '- يتحمل المستخدم مسؤولية سرية حسابه، ويمكنه تعديل بياناته أو تصديرها أو حذف حسابه في أي وقت من صفحة الملف الشخصي.',
        '',
        '### 3. الأسعار والضمان والفواتير الإلكترونية',
        '- جميع الأسعار بالجنيه المصري (EGP)، وتُحتسب القيمة النهائية والشحن والخصم على الخادم مع إصدار فاتورة إلكترونية برقم تسلسلي ورمز تحقق QR.',
        '- يحق للعميل إلغاء الطلب مجاناً قبل خروجه مع شركة الشحن عبر حسابه أو عبر خدمة عملاء الواتساب.'
      ].join('\n')
    };
  }

  if (key === 'privacy') {
    return {
      heading: POLICY_META.privacy.defaultHeading,
      intro: `في ${storeName} نحترم خصوصيتك ونلتزم بحماية بياناتك الشخصية وتوضيح مدة الاحتفاظ بالبيانات وحقوقك القانونية الكاملة.`,
      body: [
        '### 1. البيانات التي نجمعها وأطراف المعالجة',
        '- بيانات الطلب والتوصيل: الاسم، رقم الهاتف والواتساب، البريد الإلكتروني، العنوان التفصيلي، وإحداثيات الموقع على الخريطة عند اختيارها.',
        '- تُعالج المدفوعات الإلكترونية عبر بوابات مرخصة (مثل Paymob) دون حفظ أرقام البطاقات. وتُفعّل أدوات التحليل (GA4 / Meta Pixel) فقط بعد موافقتك الصريحة عبر شريط الكوكيز.',
        '',
        '### 2. مدة الاحتفاظ بالبيانات والذكاء الاصطناعي',
        '- نحتفظ بسجلات الفواتير والطلبات للمدة القانونية اللازمة (حتى 5 سنوات) وببيانات الحساب طوال فترة نشاطه، وتُحذف سجلات الجلسات المؤقتة دورياً.',
        '- تعهد عدم تدريب الذكاء الاصطناعي: لا تُستخدم بياناتك الشخصية أو محادثاتك في تدريب نماذج ذكاء اصطناعي خارجية بدون موافقة مستقلة صريحة يمكنك إلغاؤها في أي وقت.',
        '',
        '### 3. حقوقك (DSAR) والإبلاغ خلال 48 ساعة',
        '- يمكنك من ملفك الشخصي تصدير نسخة JSON كاملة من بياناتك، أو إلغاء الاشتراك التسويقي بضغطة واحدة، أو طلب الحذف الكامل وإخفاء الهوية.',
        '- نلتزم بإدارة وتوثيق أي اشتباه في خرق بيانات خلال 48 ساعة؛ يمكنك رفع بلاغ أمني فوري عبر صندوق الإبلاغ أسفل هذه الصفحة.'
      ].join('\n')
    };
  }

  if (key === 'refund') {
    return {
      heading: POLICY_META.refund.defaultHeading,
      intro: `يلتزم ${storeName} بتقديم أجهزة أصلية مفحوصة 100% مع حق المعاينة وضمان استبدال معتمد.`,
      body: [
        '### 1. الفحص والمعاينة + 14 يوم استبدال',
        '- يحق للعميل فحص الجهاز وسلامة البطاريات والكاميرات وFace ID مع المندوب قبل الدفع.',
        '- يحق الاستبدال خلال 14 يوماً من الاستلام لأي عيب صناعي غير ناتج عن سوء استخدام أو كسر أو سوائل.',
        '',
        '### 2. مدة الضمان المعتمد',
        '- ضمان 6 أشهر للأجهزة كسر زيرو وسنة كاملة للأجهزة الجديدة المتبرشمة وفق الفاتورة المعتمدة بالمتجر.'
      ].join('\n')
    };
  }

  return {
    heading: POLICY_META.shipping.defaultHeading,
    intro: `نشحن طلبات ${storeName} لجميع محافظات مصر من فرعنا الرئيسي بالمنصورة بسرعة وأمان.`,
    body: [
      '### 1. مواعيد وتكلفة التوصيل',
      `- المنصورة والدقهلية: توصيل في نفس اليوم (3 إلى 6 ساعات). التوصيل مجاني تماماً للطلبات بدءاً من ${freeThreshold}.`,
      '- القاهرة والجيزة والإسكندرية: التوصيل خلال 24 - 48 ساعة، وباقي المحافظات خلال 48 - 72 ساعة.'
    ].join('\n')
  };
}

export interface ParsedPolicySection {
  title: string;
  paragraphs: string[];
  bullets: string[];
}

export function parsePolicyBody(rawBody: string): ParsedPolicySection[] {
  const lines = String(rawBody || '').split(/\r?\n/);
  const sections: ParsedPolicySection[] = [];
  let current: ParsedPolicySection = { title: '', paragraphs: [], bullets: [] };

  const flush = () => {
    if (current.title || current.paragraphs.length || current.bullets.length) {
      sections.push(current);
      current = { title: '', paragraphs: [], bullets: [] };
    }
  };

  for (const rawLine of lines) {
    const line = rawLine.trim();
    if (!line) continue;
    if (line.startsWith('### ')) {
      flush();
      current.title = line.slice(4).trim();
    } else if (/^[-•*]\s+/.test(line)) {
      current.bullets.push(line.replace(/^[-•*]\s+/, '').trim());
    } else {
      current.paragraphs.push(line);
    }
  }
  flush();
  return sections;
}
