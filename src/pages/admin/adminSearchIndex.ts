import type { AdminSection } from './AdminShell';

export interface AdminSearchEntry {
  id: string;
  section: AdminSection;
  labelAr: string;
  labelEn: string;
  matchText?: string;
  keywords: string;
}

/**
 * Normalizes Arabic/English search input so hamzas (أ إ آ), taa marbouta (ة -> ه),
 * alif maqsura (ى -> ي), Arabic-Indic digits (٠-٩ -> 0-9), diacritics, and punctuation
 * never break Admin Dashboard searches.
 */
export function normalizeAdminQuery(raw: unknown): string {
  return String(raw || '')
    .trim()
    .toLowerCase()
    .replace(/[٠-٩]/g, d => String('٠١٢٣٤٥٦٧٨٩'.indexOf(d)))
    .replace(/[\u064B-\u065F\u0670\u0640]/g, '')
    .replace(/[أإآٱ]/g, 'ا')
    .replace(/ة/g, 'ه')
    .replace(/ى/g, 'ي')
    .replace(/[^\p{L}\p{N}\s]+/gu, ' ')
    .replace(/\s+/g, ' ')
    .trim();
}

/**
 * Deep searchable index spanning every setting, toggle, card, sub-tab, and tool
 * across all 27 Admin Dashboard pages. Every `matchText` maps to a live visible label
 * inside that section so clicking a hit switches tabs, scrolls right to it, and highlights it.
 */
export const ADMIN_DEEP_SEARCH_INDEX: AdminSearchEntry[] = [
  // === SETTINGS (المظهر وإعدادات المتجر) ===
  {
    id: 'set-free-shipping-toggle',
    section: 'settings',
    labelAr: 'تفعيل الشحن المجاني عند الوصول لحد معين',
    labelEn: 'Enable Free Shipping Threshold',
    matchText: 'تفعيل الشحن المجاني عند الوصول لحد معين',
    keywords: 'شحن مجاني الغاء ايقاف تعطيل تفعيل free shipping threshold 2500 توصيل مجانا',
  },
  {
    id: 'set-free-shipping-threshold',
    section: 'settings',
    labelAr: 'حد الشحن المجاني (ج.م)',
    labelEn: 'Free Shipping Threshold (EGP)',
    matchText: 'حد الشحن المجاني',
    keywords: '2500 حد مبلغ شحن مجاني free shipping amount',
  },
  {
    id: 'set-default-shipping-fee',
    section: 'settings',
    labelAr: 'مصاريف الشحن الافتراضية',
    labelEn: 'Default Shipping Fee',
    matchText: 'مصاريف الشحن الافتراضية',
    keywords: 'سعر شحن افتراضي 35 shipping fee default',
  },
  {
    id: 'set-shipping-rates-govs',
    section: 'settings',
    labelAr: 'إدارة أسعار الشحن، المحافظات، والمدن والمناطق',
    labelEn: 'Shipping Rates, Governorates & Cities',
    matchText: 'إدارة أسعار الشحن، المحافظات، والمدن والمناطق',
    keywords: 'شحن محافظات مدن مناطق احياء اسيوط القاهرة الاسكندرية الدقهلية المنصورة سعر التوصيل shipping rates',
  },
  {
    id: 'set-coupons',
    section: 'settings',
    labelAr: 'أكواد الخصم والكوبونات الترويجية',
    labelEn: 'Discount Coupons & Promo Codes',
    matchText: 'أكواد الخصم والكوبونات الترويجية',
    keywords: 'كوبون كود خصم ترويجي انشاء كود JOE2026 WELCOME50 promo coupon discount',
  },
  {
    id: 'set-deposit-policy',
    section: 'settings',
    labelAr: 'سياسة العربون المبدئي وإلغاء الدفع عند الاستلام',
    labelEn: 'Deposit Policy & COD Rules',
    matchText: 'سياسة العربون المبدئي',
    keywords: 'عربون دفع عند الاستلام كاش cod deposit shipping_fee ثابت نسبة وضع الاختبار بدون دفع 0',
  },
  {
    id: 'set-deposit-test-mode',
    section: 'settings',
    labelAr: 'وضع الاختبار: السماح بإتمام الطلب بدون دفع (0 ج.م الآن)',
    labelEn: 'Test Mode: Allow Checkout Without Payment',
    matchText: 'وضع الاختبار: السماح بإتمام الطلب بدون دفع',
    keywords: 'اختبار دفع مجاني بدون دفع test mode checkout cod 0',
  },
  {
    id: 'set-payment-gateway',
    section: 'settings',
    labelAr: 'بوابة الدفع الإلكتروني الموحدة (Paymob / Kashier)',
    labelEn: 'Payment Gateway (Paymob / Kashier)',
    matchText: 'بوابة الدفع الإلكتروني الموحدة',
    keywords: 'بوابة دفع كاشير باي موب بايموب فيزا ماستركارد كارت بطاقة بنكية محفظة انستاباي paymob kashier card wallet instapay',
  },
  {
    id: 'set-payment-instapay-toggle',
    section: 'settings',
    labelAr: 'تحصيل إنستاباي عبر البوابة',
    labelEn: 'InstaPay Gateway Collection Toggle',
    matchText: 'تحصيل إنستاباي عبر البوابة',
    keywords: 'انستاباي انستا باي instapay دفع تحويل',
  },
  {
    id: 'set-legacy-instapay-address',
    section: 'settings',
    labelAr: 'معرف إنستاباي (InstaPay)',
    labelEn: 'InstaPay Address',
    matchText: 'معرف إنستاباي',
    keywords: 'معرف انستاباي انستا باي حساب instapay address',
  },
  {
    id: 'set-vodafone-cash',
    section: 'settings',
    labelAr: 'رقم محفظة فودافون كاش',
    labelEn: 'Vodafone Cash Wallet Number',
    matchText: 'رقم محفظة فودافون كاش',
    keywords: 'فودافون كاش محفظة الكترونية رقم التحويل vodafone cash wallet',
  },
  {
    id: 'set-theme-studio',
    section: 'settings',
    labelAr: 'استوديو هوية وثيمات المتجر (4 ثيمات متكاملة)',
    labelEn: 'Store Theme & Identity Studio',
    matchText: 'استوديو هوية وثيمات المتجر',
    keywords: 'ثيم مظهر الوان لوجو شعار داكن نهاري فاتح ليلي theme dark light studio noir colors',
  },
  {
    id: 'set-hero-banners',
    section: 'settings',
    labelAr: 'إدارة بانرات السلايدر الترويجي بالرئيسية',
    labelEn: 'Homepage Hero Slider Banners',
    matchText: 'إدارة بانرات السلايدر الترويجي بالرئيسية',
    keywords: 'بانر سلايدر شريحة صورة عرض رئيسية hero banner slider',
  },
  {
    id: 'set-store-identity',
    section: 'settings',
    labelAr: 'اسم المتجر والسجل التجاري والبطاقة الضريبية والضريبة',
    labelEn: 'Store Name, Commercial Reg, Tax ID & VAT',
    matchText: 'اسم المتجر بالعربي',
    keywords: 'اسم المتجر سجل تجاري بطاقة ضريبية ضريبة قيمة مضافة vat tax invoice بريد بلاغات',
  },
  {
    id: 'set-social-links',
    section: 'settings',
    labelAr: 'روابط السوشيال ميديا (تيك توك، فيسبوك، إنستجرام)',
    labelEn: 'Social Links (TikTok, Facebook, Instagram)',
    matchText: 'رابط حساب فيسبوك',
    keywords: 'تيك توك فيسبوك انستجرام انستا سوشيال tiktok facebook instagram social',
  },
  {
    id: 'set-customer-service',
    section: 'settings',
    labelAr: 'بيانات التواصل وخدمة العملاء ولوكيشن الفرع ومواعيد العمل',
    labelEn: 'Customer Service, Phone, WhatsApp, Email & Branch Hours',
    matchText: 'بيانات التواصل وخدمة العملاء ولوكيشن الفرع',
    keywords: 'خدمة العملاء هاتف رقم واتساب رسمي ايميل بريد عنوان فرع خريطة لوكيشن مواعيد عمل ساعات',
  },
  {
    id: 'set-print-system',
    section: 'settings',
    labelAr: 'نظام طباعة الفواتير وبوالص الشحن التلقائي',
    labelEn: 'Auto Invoice & Shipping Label Print Settings',
    matchText: 'نظام طباعة الفواتير وبوالص الشحن التلقائي',
    keywords: 'طباعة طابعة فاتورة بوليصة حرارية مقاس ورق هوامش نسخ خط printer thermal label invoice',
  },
  {
    id: 'set-marketing-pixels',
    section: 'settings',
    labelAr: 'الميتا بيكسل وأدوات التسويق والإعلانات (Meta / GA4)',
    labelEn: 'Marketing, Meta Pixel, CAPI & GA4 Settings',
    matchText: 'توثيق النطاق',
    keywords: 'بيكسل ميتا فيسبوك جوجل اناليتكس اعلانات كتالوج فيد توثيق نطاق pixel meta capi ga4 ads feed utm',
  },
  {
    id: 'set-policy-pages',
    section: 'settings',
    labelAr: 'تعديل محتوى صفحات السياسات والشروط والأحكام',
    labelEn: 'Policy Pages, Privacy & Terms Editor',
    matchText: 'تعديل محتوى صفحات السياسات والشروط والأحكام',
    keywords: 'سياسة خصوصية شروط احكام استرجاع استبدال ضمان policy privacy terms refund return',
  },
  {
    id: 'set-categories',
    section: 'settings',
    labelAr: 'إدارة أقسام المتجر وإضافة قسم جديد',
    labelEn: 'Store Categories Manager',
    matchText: 'إضافة قسم جديد للمتجر',
    keywords: 'قسم اقسام تصنيف كاتيجوري فئة category categories',
  },

  // === AI SALES AGENT (مساعد المبيعات الذكي) ===
  {
    id: 'ai-overview-connections',
    section: 'ai_agent',
    labelAr: 'حالة ربط الخدمات الخارجية واختبار الاتصال',
    labelEn: 'AI External Services Status & Connection Test',
    matchText: 'حالة ربط الخدمات الخارجية',
    keywords: 'مساعد ذكي اجنت بوت ai اختبار اتصال فحص خدمات langsmith tavily groq webhook',
  },
  {
    id: 'ai-mode-settings',
    section: 'ai_agent',
    labelAr: 'تشغيل مساعد المبيعات ووضع الرد والـ Debounce وإيقاف الموظف البشري',
    labelEn: 'AI Mode, Debounce, Typing & Human Pause',
    matchText: 'التشغيل ووضع الرد',
    keywords: 'وضع الرد live sandbox keyword debounce تجميع رسائل typing قراءة رسائل تذكير سلة متروكة',
  },
  {
    id: 'ai-llm-pool',
    section: 'ai_agent',
    labelAr: 'مصفوفة مزودي الـ LLM والبدائل (Gemini / Groq / Requesty / OpenRouter)',
    labelEn: 'Multi-Provider LLM Failover Pool',
    matchText: 'مصفوفة مزودي الـ',
    keywords: 'llm api key مفتاح موديل gemini openrouter requesty groq failover بدائل اولوية priority vision',
  },
  {
    id: 'ai-system-prompt',
    section: 'ai_agent',
    labelAr: 'شخصية الإجنت وقواعد الرد وأكواد الكوبون المسموحة',
    labelEn: 'AI System Prompt, Sales Rules & Allowed Coupons',
    matchText: 'شخصية الإجنت وقواعد الرد',
    keywords: 'برومبت تعليمات شخصية قواعد مبيعات تفاوض خصم كوبون مسموح system prompt rules sales',
  },
  {
    id: 'ai-rag',
    section: 'ai_agent',
    labelAr: 'نظام الـ RAG ومزامنة الكتالوج وكتب المبيعات',
    labelEn: 'Hybrid RAG Index & Sales Playbooks',
    matchText: 'نظام الـ',
    keywords: 'rag pgvector embeddings متجهات مزامنة كتالوج كتب مبيعات قاعدة معرفة chunks',
  },
  {
    id: 'ai-inbox-logs-sim',
    section: 'ai_agent',
    labelAr: 'صندوق محادثات الإجنت والمحاكي وسجل LangSmith وطلبات النواقص',
    labelEn: 'AI Inbox, Simulator, LangSmith Logs & Stock Requests',
    matchText: 'مساعد المبيعات الذكي',
    keywords: 'صندوق محادثات انبوكس محاكي سيموليتر لوجز تريس langsmith trace نواقص خلصان inbox simulator logs',
  },

  // === WHATSAPP CRM (إعدادات واتساب) ===
  {
    id: 'wa-crm-server',
    section: 'whatsapp',
    labelAr: 'رابط خادم أتمتة واتساب برو وبيانات الحساب',
    labelEn: 'WhatsApp Pro CRM Server & Account',
    matchText: 'مركز أتمتة واتساب برو',
    keywords: 'واتساب برو خادم سيرفر railway بريد كلمة مرور ربط اختبار whatsapp pro crm',
  },
  {
    id: 'wa-templates',
    section: 'whatsapp',
    labelAr: 'قوالب رسائل الواتساب التلقائية والأحداث المفعّلة',
    labelEn: 'WhatsApp Auto-Triggers & Templates',
    matchText: 'حفظ إعدادات وقوالب الواتساب',
    keywords: 'قوالب رسائل واتساب اشعار طلب شحن تسليم تجربة templates triggers notification',
  },
  {
    id: 'wa-logs',
    section: 'whatsapp',
    labelAr: 'سجل إشعارات الواتساب من قاعدة البيانات',
    labelEn: 'WhatsApp Notifications Log',
    matchText: 'سجل إشعارات الواتساب',
    keywords: 'سجل اشعارات واتساب رسائل مرسلة فشل logs',
  },

  // === PRODUCTS & REVIEWS (المنتجات) ===
  {
    id: 'prod-hide-all-prices-whatsapp',
    section: 'products',
    labelAr: 'إخفاء كل أسعار المنتجات واستبدالها بـ اسأل عن السعر عبر الواتساب',
    labelEn: 'Hide All Product Prices (Ask via WhatsApp)',
    matchText: 'اسأل عبر الواتساب',
    keywords: 'اخفاء الاسعار شيل كل الاسعار ازالة الاسعار مسح الاسعار اسال عن السعر واتساب وتس اب hide prices whatsapp ask for price restore اظهار الاسعار',
  },
  {
    id: 'prod-catalog-manager',
    section: 'products',
    labelAr: 'تعديل الأسعار والمخزون والضمان والظهور الجماعي للمنتجات',
    labelEn: 'Bulk Edit Prices, Stock, Warranty & Visibility',
    matchText: 'اختر الخاصية المطلوب تعديلها',
    keywords: 'منتجات تعديل جماعي اسعار سعر ضمان مخزون ماركة اخفاء اظهار bulk edit price stock',
  },
  {
    id: 'prod-reviews',
    section: 'products',
    labelAr: 'مراجعة تقييمات وتعليقات العملاء',
    labelEn: 'Customer Reviews Moderation',
    matchText: 'مراجعة تقييمات وتعليقات العملاء',
    keywords: 'تقييمات تعليقات ريفيو موافقة نجوم reviews moderation comments',
  },
  {
    id: 'prod-categories',
    section: 'products',
    labelAr: 'إضافة وتعديل أقسام المتجر',
    labelEn: 'Add & Edit Store Categories',
    matchText: 'إضافة قسم جديد للمتجر',
    keywords: 'اضافة قسم تعديل قسم اقسام كاتيجوري category',
  },

  // === SCRAPED CATALOG ===
  {
    id: 'scr-import',
    section: 'scraped_catalog',
    labelAr: 'استيراد ومراجعة منتجات الويب سكرابينج وسحب الصور',
    labelEn: 'Import Scraped Products & Sync Images',
    matchText: 'اعتماد المنتج وتحديد سعر البيع',
    keywords: 'سكرابينج سحب صور اعتماد منتج استيراد scraped catalog images',
  },

  // === INVENTORY / REPORTS / QUALITY / STOCKTAKE / REORDER ===
  {
    id: 'inv-excel',
    section: 'inventory',
    labelAr: 'رفع إكسل جماعي وإضافة صنف جديد للمخزون',
    labelEn: 'Bulk Excel Upload & Add Inventory Item',
    matchText: 'رفع إكسل جماعي',
    keywords: 'اكسل excel csv رفع استيراد مخزون صنف جديد',
  },
  {
    id: 'inv-reports',
    section: 'inventory',
    labelAr: 'تقارير المخزون (النافد / أقل من الحد / أرصدة سالبة)',
    labelEn: 'Inventory Reports (Out of Stock / Low / Negative)',
    matchText: 'تقارير المخزون حسب اختيارك',
    keywords: 'تقرير مخزون نافد خلصان قليل سالب inventory reports low stock',
  },
  {
    id: 'qual-review',
    section: 'quality',
    labelAr: 'مراجعة جودة البيانات والصور التوضيحية وبدون سعر أو صورة',
    labelEn: 'Data & Missing Price/Image Quality Audit',
    matchText: 'مراجعة بيانات المنتجات والصور',
    keywords: 'مراجعة بيانات صور ناقصة بدون سعر بدون صورة توضيحية quality missing image price',
  },
  {
    id: 'stocktake-scan',
    section: 'stocktake',
    labelAr: 'الجرد الفعلي بالكاميرا وكشف فروق الجرد وتحديث سهل',
    labelEn: 'Barcode Stocktake & Variance Report',
    matchText: 'الجرد الفعلي وتحديث سهل',
    keywords: 'جرد كاميرا مسح باركود فروق stocktake scanner barcode',
  },
  {
    id: 'reorder-plan',
    section: 'reorder',
    labelAr: 'خطة إعادة الطلب والنواقص',
    labelEn: 'Reorder Plan & Restock List',
    matchText: 'خطة إعادة الطلب',
    keywords: 'اعادة طلب نواقص توريد شراء reorder restock',
  },
  {
    id: 'suppliers-quotes',
    section: 'suppliers',
    labelAr: 'إضافة ومقارنة عروض أسعار الموردين',
    labelEn: 'Supplier Price Quotes',
    matchText: 'إضافة عرض',
    keywords: 'موردين عروض اسعار جملة تكلفة supplier quotes',
  },

  // === ORDERS, FULFILLMENT, SUPPORT, CRM, GUESTS, USERS, EMAILS ===
  {
    id: 'ord-payment-attempts',
    section: 'orders',
    labelAr: 'سجل محاولات الدفع وتفاصيل التحويلات',
    labelEn: 'Payment Attempts & Gateway Logs',
    matchText: 'سجل محاولات الدفع',
    keywords: 'محاولات دفع فاشلة باي موب كاشير ايصال تحويل payment attempts failed',
  },
  {
    id: 'ord-registered',
    section: 'orders',
    labelAr: 'الطلبات المسجلة وتغيير الحالة والشحن والطباعة',
    labelEn: 'Orders List, Status, Shipping & Print',
    matchText: 'الطلبات المسجلة',
    keywords: 'طلبات اوردرات تغيير حالة شحن بوليصة طباعة فاتورة orders invoice',
  },
  {
    id: 'fulf-shipping',
    section: 'fulfillment',
    labelAr: 'تجهيز وتعبئة الطلبات والتأكيد بالباركود وشركات الشحن',
    labelEn: 'Order Packing, SKU Scan & Couriers',
    matchText: 'التجهيز والشحن',
    keywords: 'تجهيز تعبئة شحن مندوب بوليصة باركود fulfillment packing courier',
  },
  {
    id: 'sup-tickets',
    section: 'support',
    labelAr: 'تذاكر الدعم الفني والتصعيد وإغلاق المحادثات',
    labelEn: 'Support Tickets & Escalation',
    matchText: 'بدء محادثة جديدة',
    keywords: 'دعم فني شكاوى تذاكر تصعيد support tickets',
  },
  {
    id: 'crm-carts',
    section: 'crm',
    labelAr: 'سجل سلات الشراء الحية والمتروكة',
    labelEn: 'Live & Abandoned Shopping Carts',
    matchText: 'سجل سلات الشراء الحية والمتروكة',
    keywords: 'سلات متروكة سلة حية عملاء abandoned carts crm',
  },
  {
    id: 'guests-export',
    section: 'guests',
    labelAr: 'سجل الزوار بدون حساب وتصدير بياناتهم',
    labelEn: 'Guest Visitors Log & Export',
    matchText: 'سجل الزوار بدون حساب',
    keywords: 'زوار بدون حساب تصدير تحليلات guests visitors export',
  },
  {
    id: 'users-permissions',
    section: 'users',
    labelAr: 'صلاحيات الفريق وتحديد الصفحات وإضافة حساب جديد',
    labelEn: 'Team Permissions, Roles & Add User',
    matchText: 'المستخدمون وصلاحيات الفريق',
    keywords: 'صلاحيات ادمن موظف مدير فريق حساب جديد دور rbac users roles permissions',
  },
  {
    id: 'emails-test',
    section: 'emails',
    labelAr: 'قوالب البريد الإلكتروني وألوان الرسالة وإرسال إيميل تجريبي',
    labelEn: 'Email Templates, Colors & Live Test Email',
    matchText: 'إرسال إيميل تجريبي',
    keywords: 'ايميل بريد قالب otp كود تحقق لون تجربة email template test',
  },

  // === STORE TOOLS ===
  {
    id: 'screens-search',
    section: 'screens',
    labelAr: 'فاحص الاسكرينات والتوافق ومكان الرف',
    labelEn: 'Screen Protector Compatibility Finder',
    matchText: 'فاحص الاسكرينات والتوافق',
    keywords: 'اسكرينة باكتة توافق رف screen finder',
  },
  {
    id: 'covers-search',
    section: 'covers',
    labelAr: 'دليل الكفرات الموجودة في صور المحل',
    labelEn: 'Cover Guide & Photo Lookup',
    matchText: 'الكفرات الموجودة في صور المحل',
    keywords: 'كفر جراب دليل صور cover finder',
  },
  {
    id: 'pricing-margin',
    section: 'pricing',
    labelAr: 'حاسبة هامش الربح وسعر البيع',
    labelEn: 'Profit Margin & Sale Price Calculator',
    matchText: 'حاسبة هامش الربح',
    keywords: 'ربح هامش تسعير تكلفة calculator margin profit',
  },
  {
    id: 'labels-barcode',
    section: 'labels',
    labelAr: 'بطاقات الأسعار وملصقات الباركود وتوليد 20...',
    labelEn: 'Price Labels & Barcode Generator',
    matchText: 'بطاقات الأسعار وملصقات الباركود',
    keywords: 'باركود ملصق ليبل طباعة سعر 20 barcode label print',
  },
  {
    id: 'tools-hub',
    section: 'tools',
    labelAr: 'مركز الأدوات والتشغيل اليومي',
    labelEn: 'Tools Center',
    matchText: 'مركز الأدوات',
    keywords: 'ادوات مركز تشغيل tools center',
  },

  // === POINTS, SAHL, SECURITY, OVERVIEW, ANALYTICS ===
  {
    id: 'pts-toggle',
    section: 'points',
    labelAr: 'تفعيل أو إيقاف نظام النقاط والمكافآت وقيمة النقطة',
    labelEn: 'Loyalty Points Toggle, Value & Expiry',
    matchText: 'إدارة نظام النقاط والمكافآت',
    keywords: 'نقاط مكافات ولاء استبدال صلاحية ترحيب تقييم points loyalty rewards',
  },
  {
    id: 'sahl-sync',
    section: 'sahl',
    labelAr: 'ربط سهل الحقيقي (RPA) والتوكن وطابور المزامنة والاختبار',
    labelEn: 'Sahl Desktop RPA Sync, Token & Test Queue',
    matchText: 'اختبار دفع كامل',
    keywords: 'سهل rpa توكن مزامنة طابور لابتوب مرتجع اضافة صنف sahl sync desktop token',
  },
  {
    id: 'sec-2fa',
    section: 'security',
    labelAr: 'المصادقة الثنائية (2FA) لتأمين حساب الإدارة',
    labelEn: 'Two-Factor Authentication (2FA)',
    matchText: 'المصادقة الثنائية',
    keywords: 'مصادقة ثنائية 2fa totp authenticator امان security',
  },
  {
    id: 'sec-alerts-audit',
    section: 'security',
    labelAr: 'تنبيهات التشغيل وتعارض الدفع والأمان وبلاغات الخرق وسجل المراجعة',
    labelEn: 'Operational Alerts, Breach Reports & Audit Log',
    matchText: 'تنبيهات التشغيل وتعارض الدفع والأمان',
    keywords: 'تنبيهات امان خرق بيانات 48 ساعة سجل مراجعة audit log alerts breach',
  },
  {
    id: 'ov-tasks',
    section: 'overview',
    labelAr: 'المهام القابلة للمتابعة والأكثر رغبة وغير متوفر وأحدث الطلبات',
    labelEn: 'Actionable Tasks, Wanted Out-of-Stock & Latest Orders',
    matchText: 'المهام القابلة للمتابعة',
    keywords: 'مهام متابعة ناقص غير متوفر احدث طلبات overview tasks',
  },
  {
    id: 'ana-sales',
    section: 'analytics',
    labelAr: 'تحليلات المبيعات والإيرادات والزيارات',
    labelEn: 'Sales & Revenue Analytics',
    matchText: 'تحليلات المبيعات',
    keywords: 'تحليلات مبيعات ايرادات ارباح زيارات analytics revenue',
  },
];

export function searchAdminDeepIndex(
  query: string,
  allowedSections?: string[]
): AdminSearchEntry[] {
  const normQ = normalizeAdminQuery(query);
  if (!normQ) return [];
  const tokens = normQ.split(' ').filter(Boolean);

  const scored: Array<{ entry: AdminSearchEntry; score: number }> = [];
  for (const entry of ADMIN_DEEP_SEARCH_INDEX) {
    if (allowedSections && !allowedSections.includes(entry.section)) continue;
    const normTitleAr = normalizeAdminQuery(entry.labelAr);
    const normTitleEn = normalizeAdminQuery(entry.labelEn);
    const normHay = normalizeAdminQuery(`${entry.labelAr} ${entry.labelEn} ${entry.matchText || ''} ${entry.keywords}`);
    if (!tokens.every(tok => normHay.includes(tok))) continue;

    let score = 0;
    if (normTitleAr === normQ || normTitleEn === normQ) score += 100;
    else if (normTitleAr.includes(normQ)) score += 60;
    else if (normTitleEn.includes(normQ)) score += 45;
    score += tokens.filter(tok => normTitleAr.includes(tok)).length * 10;
    score += tokens.filter(tok => normTitleEn.includes(tok)).length * 6;
    scored.push({ entry, score });
  }

  scored.sort((a, b) => b.score - a.score);
  return scored.slice(0, 12).map(s => s.entry);
}
