import { randomBytes, randomUUID } from 'node:crypto';

export const SAHL_TOOL_CATALOG = [
  {
    tool: 'ensure_sahl_running',
    category: 'البرنامج والحماية',
    label: 'تشغيل برنامج سهل إن لم يكن مفتوحاً',
    description: 'يفحص إن كان Sahl.exe يعمل؛ لو مقفول يفتحه وينتظر ظهور النافذة.',
    params: [{ key: 'waitSeconds', label: 'أقصى مدة انتظار (ثانية)', type: 'number', default: 20 }],
  },
  {
    tool: 'click_trial_button',
    category: 'البرنامج والحماية',
    label: 'الضغط على زر «تجربة سهل»',
    description: 'لو ظهرت شاشة النسخة التجريبية يضغط تجربة سهل تلقائياً.',
    params: [{ key: 'timeout', label: 'مهلة الانتظار (ثانية)', type: 'number', default: 10 }],
  },
  {
    tool: 'login_sahl',
    category: 'البرنامج والحماية',
    label: 'تسجيل الدخول كمدير النظام',
    description: 'لو ظهرت شاشة الدخول يدخل بالمستخدم وكلمة المرور المحفوظة على اللابتوب.',
    params: [{ key: 'username', label: 'اسم المستخدم', type: 'text', default: 'مدير النظام' }],
  },
  {
    tool: 'force_focus_sahl',
    category: 'البرنامج والحماية',
    label: 'إظهار سهل فوق كل البرامج (Topmost)',
    description: 'يفك تصغير سهل ويرفعه فوق Chrome وأي نافذة مغطية عليه ويتأكد إنه في المقدمة.',
    params: [{ key: 'makeTopmost', label: 'تثبيت في المقدمة مؤقتاً', type: 'boolean', default: true }],
  },
  {
    tool: 'lock_user_input',
    category: 'البرنامج والحماية',
    label: 'قفل الماوس والكيبورد مؤقتاً',
    description: 'يمنع إشارات الماوس والكيبورد الحقيقية أثناء تنفيذ المهمة فقط (Ctrl+Alt+Esc للإلغاء).',
    params: [{ key: 'maxSeconds', label: 'أقصى مدة قفل (ثانية)', type: 'number', default: 90 }],
  },
  {
    tool: 'unlock_user_input',
    category: 'البرنامج والحماية',
    label: 'فك قفل الماوس والكيبورد',
    description: 'يرجّع التحكم بالماوس والكيبورد فوراً.',
    params: [],
  },
  {
    tool: 'open_tab',
    category: 'التبويبات والحسابات',
    label: 'فتح/الانتقال لتبويب في سهل',
    description: 'يفتح أو يبدّل لتبويب: بيع | مرتجع بيع | شراء | مرتجع شراء | تسوية مخزن | جرد مخزن | الحسابات | البضاعة | الخزينة | الفواتير | الرئيسية.',
    params: [
      {
        key: 'tab',
        label: 'التبويب',
        type: 'select',
        default: 'sale',
        options: [
          { value: 'sale', label: 'بيع | جديد' },
          { value: 'sales_return', label: 'مرتجع بيع | جديد' },
          { value: 'purchase', label: 'شراء | جديد' },
          { value: 'purchase_return', label: 'مرتجع شراء | جديد' },
          { value: 'stock_adjust', label: 'تسوية مخزن | جديد' },
          { value: 'stocktake', label: 'جرد مخزن | جديد' },
          { value: 'accounts', label: 'الحسابات' },
          { value: 'items', label: 'البضاعة' },
          { value: 'treasury', label: 'الخزينة' },
          { value: 'invoices', label: 'الفواتير' },
          { value: 'home', label: 'ابدأ مع سهل' },
        ],
      },
    ],
  },
  {
    tool: 'find_and_delete_sale_invoice',
    category: 'الإلغاء والمرتجعات',
    label: 'البحث عن فاتورة بيع وحذفها من سهل',
    description: 'يفتح الفواتير (الفترة: الكل)، يحدد الفاتورة برقمها، يفتحها للتحقق من رقمها، يحذفها، ويؤكد استرجاع الكمية للمخزون مع منع الصدى.',
    params: [
      { key: 'invoiceNumber', label: 'رقم فاتورة سهل', type: 'text', default: '{{targetSahlInvoice}}' },
      { key: 'orderNumber', label: 'رقم طلب Joe Store للتحقق (اختياري)', type: 'text', default: '{{orderNumber}}' },
    ],
  },
  {
    tool: 'ensure_customer',
    category: 'التبويبات والحسابات',
    label: 'إنشاء/تجهيز حساب عميل',
    description: 'ينشئ حساب عميل بالاسم والموبايل والعنوان لو مش موجود.',
    params: [
      { key: 'name', label: 'اسم العميل', type: 'text', default: '{{targetAccountName}}' },
      { key: 'phone', label: 'الموبايل', type: 'text', default: '{{customerPhone}}' },
      { key: 'address', label: 'العنوان', type: 'text', default: '{{customerAddress}}' },
      { key: 'notes', label: 'ملاحظات', type: 'text', default: 'Joe Store Agent' },
    ],
  },
  {
    tool: 'ensure_item',
    category: 'التبويبات والحسابات',
    label: 'إنشاء صنف جديد في سهل (إن لم يوجد)',
    description: 'يفحص جدول البضاعة أولاً لمنع التكرار؛ لو الصنف غير موجود يفتح بطاقة جديد ويحفظ الاسم والباركود وسعر البيع.',
    params: [],
  },
  {
    tool: 'add_order_items',
    category: 'الفاتورة والأصناف',
    label: 'إضافة جميع أصناف الأوردر',
    description: 'يبحث عن كل منتج بكل الباركودات المحتملة ويضيف الكمية والسعر.',
    params: [],
  },
  {
    tool: 'add_single_item',
    category: 'الفاتورة والأصناف',
    label: 'إضافة صنف محدد يدوياً',
    description: 'يضيف صنف معين بالباركود والكمية والسعر.',
    params: [
      { key: 'barcode', label: 'الباركود / الكود', type: 'text', default: 'prod-hunter-pd-25w' },
      { key: 'quantity', label: 'الكمية', type: 'number', default: 1 },
      { key: 'unitPrice', label: 'سعر البيع (-1 = سعر سهل)', type: 'number', default: -1 },
    ],
  },
  {
    tool: 'set_invoice_account',
    category: 'الفاتورة والأصناف',
    label: 'تحديد حساب العميل في الفاتورة',
    description: 'يكتب اسم العميل في خانة الحساب ويؤكده.',
    params: [{ key: 'name', label: 'اسم الحساب', type: 'text', default: '{{targetAccountName}}' }],
  },
  {
    tool: 'set_invoice_notes',
    category: 'الفاتورة والأصناف',
    label: 'كتابة ملاحظات الفاتورة',
    description: 'يدعم المتغيرات مثل {{orderNumber}}, {{customerName}}, {{customerPhone}}.',
    params: [
      {
        key: 'template',
        label: 'قالب الملاحظات',
        type: 'textarea',
        default: 'JoeStore #{{orderNumber}} | {{paymentMethod}} | {{customerName}} | {{customerPhone}}',
      },
    ],
  },
  {
    tool: 'open_payment_f11',
    category: 'الدفع والحفظ',
    label: 'فتح شاشة السداد F11',
    description: 'يضغط زر سداد F11 لفتح بطاقة توزيع الدفع والخزائن.',
    params: [],
  },
  {
    tool: 'apply_payment_split',
    category: 'الدفع والحفظ',
    label: 'تنفيذ السداد / تقسيم الدفع',
    description: 'يوجه المدفوع للخزينة المطابقة (Paymob / فودافون كاش / إنستا باي) والباقي آجل.',
    params: [
      {
        key: 'mode',
        label: 'وضع الدفع',
        type: 'select',
        default: 'order',
        options: [
          { value: 'order', label: 'حسب بيانات الأوردر' },
          { value: 'full_cash', label: 'كامل نقدي' },
          { value: 'full_credit', label: 'كامل آجل' },
        ],
      },
    ],
  },
  {
    tool: 'save_invoice_f9',
    category: 'الدفع والحفظ',
    label: 'حفظ الفاتورة (F9 / F12)',
    description: 'يحفظ الفاتورة ويسجّل رقمها لمنع الصدى في المزامنة العكسية.',
    params: [{ key: 'withoutPrint', label: 'حفظ بدون طباعة (F9)', type: 'boolean', default: true }],
  },
  {
    tool: 'new_invoice_f10',
    category: 'الدفع والحفظ',
    label: 'فاتورة جديدة (F10)',
    description: 'يفرّغ الشاشة أو يقفل التبويب المحفوظ استعداداً للطلب التالي.',
    params: [],
  },
  {
    tool: 'sync_items_from_sahl',
    category: 'المزامنة العكسية (سهل → جو ستور)',
    label: 'قراءة ومزامنة أصناف ومخزون سهل',
    description: 'ينسخ جدول البضاعة (Ctrl+A/C) بأمان، يقارن الاختلافات، ويرسلها لجو ستور.',
    params: [],
  },
  {
    tool: 'sync_invoices_from_sahl',
    category: 'المزامنة العكسية (سهل → جو ستور)',
    label: 'قراءة ومزامنة فواتير بيع سهل',
    description: 'يقرأ الفواتير المسجلة في سهل ويرسل الحركات الحقيقية (يتجاهل صدى البوت).',
    params: [],
  },
  {
    tool: 'sync_accounts_from_sahl',
    category: 'المزامنة العكسية (سهل → جو ستور)',
    label: 'قراءة ومزامنة أرصدة العملاء',
    description: 'يقرأ أرصدة الحسابات (مدين/دائن) من تبويب الحسابات ويرسل التغييرات.',
    params: [],
  },
  {
    tool: 'sync_treasury_from_sahl',
    category: 'المزامنة العكسية (سهل → جو ستور)',
    label: 'قراءة ومزامنة حركات الخزينة',
    description: 'يقرأ حركات الوارد والمنصرف من تبويب الخزينة ويرسل التغييرات.',
    params: [],
  },
  {
    tool: 'flush_reverse_outbox',
    category: 'المزامنة العكسية (سهل → جو ستور)',
    label: 'رفع طابور تغييرات سهل إلى جو ستور',
    description: 'يرسل كل الأحداث العكسية المعلقة إلى لوحة الإدارة.',
    params: [],
  },
  {
    tool: 'click_button_by_text',
    category: 'أدوات عامة',
    label: 'الضغط على أي زر بالاسم',
    description: 'يبحث عن أي زر ظاهر في سهل يحتوي على النص المكتوب ويضغطه.',
    params: [{ key: 'text', label: 'نص الزر', type: 'text', default: 'تحديث' }],
  },
  {
    tool: 'dismiss_popups',
    category: 'أدوات عامة',
    label: 'إغلاق رسائل التأكيد والتنبيه',
    description: 'يقبل أو يلغي أي رسالة منبثقة في سهل.',
    params: [{ key: 'accept', label: 'موافق / نعم (وإلا إلغاء)', type: 'boolean', default: true }],
  },
  {
    tool: 'wait_seconds',
    category: 'أدوات عامة',
    label: 'انتظار',
    description: 'توقف مؤقت بالثواني بين خطوتين.',
    params: [{ key: 'seconds', label: 'عدد الثواني', type: 'number', default: 1 }],
  },
  {
    tool: 'send_server_ack',
    category: 'السيرفر والمراجعة',
    label: 'إرسال تأكيد لجو ستور (ACK)',
    description: 'يعلم الأوردر كمكتمل برقم الفاتورة.',
    params: [],
  },
  {
    tool: 'run_reconcile',
    category: 'السيرفر والمراجعة',
    label: 'تشغيل مراجعة آخر ساعة',
    description: 'يفحص طلبات جو ستور ويعيد جدولة أي أوردر ناقص أو معلق أو فاشل.',
    params: [{ key: 'lookbackMinutes', label: 'فترة المراجعة (دقيقة)', type: 'number', default: 60 }],
  },
];

export const DEFAULT_SAHL_WORKFLOWS = [
  {
    id: 'launch_and_login',
    name: 'تشغيل سهل وإحضاره للمقدمة وتسجيل الدخول',
    description: 'يتحقق لو برنامج سهل مقفول يفتحه، يضغط تجربة سهل، يسجل الدخول، ويرفعه فوق كل البرامج.',
    trigger: 'manual_or_precheck',
    enabled: true,
    steps: [
      { id: 'st-launch-1', tool: 'ensure_sahl_running', label: 'التحقق من تشغيل سهل (أو فتحه)', enabled: true, params: { waitSeconds: 20 } },
      { id: 'st-launch-2', tool: 'click_trial_button', label: 'الضغط على زر «تجربة سهل» إن ظهر', enabled: true, params: { timeout: 10 } },
      { id: 'st-launch-3', tool: 'login_sahl', label: 'تسجيل الدخول كمدير النظام', enabled: true, params: { username: 'مدير النظام' } },
      { id: 'st-launch-4', tool: 'force_focus_sahl', label: 'رفع سهل فوق كل البرامج (Topmost)', enabled: true, params: { makeTopmost: true } },
      { id: 'st-launch-5', tool: 'open_tab', label: 'فتح تبويب بيع | جديد', enabled: true, params: { tab: 'sale' } },
    ],
  },
  {
    id: 'sale_full_payment',
    name: 'فاتورة بيع — دفع كامل (Joe Store → سهل)',
    description: 'يسجل الطلب تحت عميل أونلاين موحّد + تفاصيل العميل في ملاحظات + قفل الماوس والكيبورد مؤقتاً.',
    trigger: 'order_full_payment',
    enabled: true,
    steps: [
      { id: 'sf-1', tool: 'ensure_sahl_running', label: 'التأكد من تشغيل سهل (أو فتحه)', enabled: true, params: { waitSeconds: 20 } },
      { id: 'sf-2', tool: 'click_trial_button', label: 'الضغط على «تجربة سهل» لو ظاهر', enabled: true, params: { timeout: 10 } },
      { id: 'sf-3', tool: 'login_sahl', label: 'الدخول من شاشة تسجيل الدخول', enabled: true, params: { username: 'مدير النظام' } },
      { id: 'sf-4', tool: 'force_focus_sahl', label: 'رفع سهل فوق أي نافذة مغطية عليه', enabled: true, params: { makeTopmost: true } },
      { id: 'sf-5', tool: 'ensure_customer', label: 'تجهيز حساب «عميل أونلاين Joe Store»', enabled: true, params: { name: '{{defaultOnlineCustomer}}', phone: '', address: '', notes: 'حساب موحّد لطلبات الموقع المدفوعة بالكامل' } },
      { id: 'sf-6', tool: 'open_tab', label: 'فتح تبويب بيع | جديد', enabled: true, params: { tab: 'sale' } },
      { id: 'sf-7', tool: 'add_order_items', label: 'إضافة جميع أصناف الأوردر بالباركود', enabled: true, params: {} },
      { id: 'sf-8', tool: 'set_invoice_account', label: 'اختيار حساب العميل في الفاتورة', enabled: true, params: { name: '{{defaultOnlineCustomer}}' } },
      { id: 'sf-9', tool: 'set_invoice_notes', label: 'كتابة بيانات العميل ورقم الأوردر في ملاحظات', enabled: true, params: { template: 'JoeStore #{{orderNumber}} | طريقة:{{paymentMethod}} | عميل:{{customerName}} | ت:{{customerPhone}} | {{customerAddress}} | {{notes}}' } },
      { id: 'sf-10', tool: 'open_payment_f11', label: 'فتح شاشة السداد F11', enabled: true, params: {} },
      { id: 'sf-11', tool: 'apply_payment_split', label: 'تحصيل المبلغ في خزينة الدفع', enabled: true, params: { mode: 'order' } },
      { id: 'sf-12', tool: 'save_invoice_f9', label: 'حفظ الفاتورة بدون طباعة (F9)', enabled: true, params: { withoutPrint: true } },
      { id: 'sf-13', tool: 'new_invoice_f10', label: 'تجهيز فاتورة جديدة للطلب التالي (F10)', enabled: true, params: {} },
      { id: 'sf-14', tool: 'send_server_ack', label: 'إرسال تأكيد الإنجاز (ACK)', enabled: true, params: {} },
    ],
  },
  {
    id: 'sale_partial_credit',
    name: 'فاتورة بيع — دفع جزئي أو آجل (Joe Store → سهل)',
    description: 'ينشئ حساب عميل حقيقي بالاسم والموبايل ويقسّم الدفع داخل سداد F11 (مدفوع + الباقي آجل).',
    trigger: 'order_partial_or_credit',
    enabled: true,
    steps: [
      { id: 'sp-1', tool: 'ensure_sahl_running', label: 'التأكد من تشغيل سهل (أو فتحه)', enabled: true, params: { waitSeconds: 20 } },
      { id: 'sp-2', tool: 'click_trial_button', label: 'الضغط على «تجربة سهل» لو ظاهر', enabled: true, params: { timeout: 10 } },
      { id: 'sp-3', tool: 'login_sahl', label: 'الدخول من شاشة تسجيل الدخول', enabled: true, params: { username: 'مدير النظام' } },
      { id: 'sp-4', tool: 'force_focus_sahl', label: 'رفع سهل فوق أي نافذة مغطية عليه', enabled: true, params: { makeTopmost: true } },
      { id: 'sp-5', tool: 'ensure_customer', label: 'إنشاء/تجهيز حساب العميل الآجل', enabled: true, params: { name: '{{targetAccountName}}', phone: '{{customerPhone}}', address: '{{customerAddress}}', notes: 'تم الإنشاء تلقائياً عبر Joe Store Agent' } },
      { id: 'sp-6', tool: 'open_tab', label: 'فتح تبويب بيع | جديد', enabled: true, params: { tab: 'sale' } },
      { id: 'sp-7', tool: 'add_order_items', label: 'إضافة جميع أصناف الأوردر بالباركود', enabled: true, params: {} },
      { id: 'sp-8', tool: 'set_invoice_account', label: 'ربط الفاتورة بحساب العميل الآجل', enabled: true, params: { name: '{{targetAccountName}}' } },
      { id: 'sp-9', tool: 'set_invoice_notes', label: 'كتابة تفاصيل التقسيم ورقم الأوردر', enabled: true, params: { template: 'JoeStore #{{orderNumber}} | طريقة:{{paymentMethod}} | مدفوع:{{paidAmount}} | آجل:{{remainingAmount}} | {{customerAddress}} | {{notes}}' } },
      { id: 'sp-10', tool: 'open_payment_f11', label: 'فتح شاشة السداد F11', enabled: true, params: {} },
      { id: 'sp-11', tool: 'apply_payment_split', label: 'تقسيم المبلغ (مدفوع للخزينة + الباقي آجل)', enabled: true, params: { mode: 'order' } },
      { id: 'sp-12', tool: 'save_invoice_f9', label: 'حفظ الفاتورة بدون طباعة (F9)', enabled: true, params: { withoutPrint: true } },
      { id: 'sp-13', tool: 'new_invoice_f10', label: 'تجهيز فاتورة جديدة للطلب التالي (F10)', enabled: true, params: {} },
      { id: 'sp-14', tool: 'send_server_ack', label: 'إرسال تأكيد الإنجاز (ACK)', enabled: true, params: {} },
    ],
  },
  {
    id: 'cancel_sales_invoice',
    name: 'إلغاء / حذف فاتورة بيع من سهل (Cancel → إرجاع المخزون)',
    description: 'عند إلغاء أوردر من Joe Store، يبحث عن فاتورته في سهل برقمها، يتحقق منها، يحذفها لاسترجاع المخزون، ويمنع الصدى المزدوج.',
    trigger: 'order_cancelled',
    enabled: true,
    steps: [
      { id: 'cn-1', tool: 'ensure_sahl_running', label: 'التأكد من تشغيل سهل', enabled: true, params: { waitSeconds: 20 } },
      { id: 'cn-2', tool: 'click_trial_button', label: 'الضغط على «تجربة سهل» لو ظاهر', enabled: true, params: { timeout: 10 } },
      { id: 'cn-3', tool: 'login_sahl', label: 'الدخول من شاشة تسجيل الدخول', enabled: true, params: { username: 'مدير النظام' } },
      { id: 'cn-4', tool: 'force_focus_sahl', label: 'رفع سهل فوق كل البرامج', enabled: true, params: { makeTopmost: true } },
      { id: 'cn-5', tool: 'find_and_delete_sale_invoice', label: 'العثور على فاتورة البيع وحذفها بعد التحقق', enabled: true, params: { invoiceNumber: '{{targetSahlInvoice}}', orderNumber: '{{orderNumber}}' } },
      { id: 'cn-6', tool: 'send_server_ack', label: 'إرسال تأكيد الإلغاء (ACK)', enabled: true, params: {} },
    ],
  },
  {
    id: 'sales_return',
    name: 'مرتجع بيع (جزئي أو كامل) في سهل',
    description: 'يفتح فاتورة «مرتجع بيع | جديد» لإرجاع أصناف محددة للمخزون بدون حذف الفاتورة الأصلية.',
    trigger: 'order_return',
    enabled: true,
    steps: [
      { id: 'rt-1', tool: 'ensure_sahl_running', label: 'التأكد من تشغيل سهل', enabled: true, params: { waitSeconds: 20 } },
      { id: 'rt-2', tool: 'click_trial_button', label: 'الضغط على «تجربة سهل» لو ظاهر', enabled: true, params: { timeout: 10 } },
      { id: 'rt-3', tool: 'login_sahl', label: 'الدخول من شاشة تسجيل الدخول', enabled: true, params: { username: 'مدير النظام' } },
      { id: 'rt-4', tool: 'force_focus_sahl', label: 'رفع سهل فوق كل البرامج', enabled: true, params: { makeTopmost: true } },
      { id: 'rt-5', tool: 'open_tab', label: 'فتح تبويب مرتجع بيع | جديد', enabled: true, params: { tab: 'sales_return' } },
      { id: 'rt-6', tool: 'add_order_items', label: 'إضافة الأصناف المرتجعة بالباركود', enabled: true, params: {} },
      { id: 'rt-7', tool: 'set_invoice_account', label: 'ربط المرتجع بحساب العميل', enabled: true, params: { name: '{{targetAccountName}}' } },
      { id: 'rt-8', tool: 'set_invoice_notes', label: 'كتابة رقم الأوردر المرتجع في الملاحظات', enabled: true, params: { template: 'JoeStore RETURN #{{orderNumber}} | {{customerName}} | {{notes}}' } },
      { id: 'rt-9', tool: 'save_invoice_f9', label: 'حفظ فاتورة المرتجع بدون طباعة (F9)', enabled: true, params: { withoutPrint: true } },
      { id: 'rt-10', tool: 'new_invoice_f10', label: 'إغلاق / تجهيز شاشة جديدة (F10)', enabled: true, params: {} },
      { id: 'rt-11', tool: 'send_server_ack', label: 'إرسال تأكيد المرتجع (ACK)', enabled: true, params: {} },
    ],
  },
  {
    id: 'purchase_invoice',
    name: 'فاتورة شراء / توريد بضاعة في سهل',
    description: 'يفتح فاتورة «شراء | جديد» لإضافة كميات جديدة للمخزون من الموردين تلقائياً.',
    trigger: 'purchase_restock',
    enabled: true,
    steps: [
      { id: 'pu-1', tool: 'ensure_sahl_running', label: 'التأكد من تشغيل سهل', enabled: true, params: { waitSeconds: 20 } },
      { id: 'pu-2', tool: 'click_trial_button', label: 'الضغط على «تجربة سهل» لو ظاهر', enabled: true, params: { timeout: 10 } },
      { id: 'pu-3', tool: 'login_sahl', label: 'الدخول من شاشة تسجيل الدخول', enabled: true, params: { username: 'مدير النظام' } },
      { id: 'pu-4', tool: 'force_focus_sahl', label: 'رفع سهل فوق كل البرامج', enabled: true, params: { makeTopmost: true } },
      { id: 'pu-5', tool: 'open_tab', label: 'فتح تبويب شراء | جديد', enabled: true, params: { tab: 'purchase' } },
      { id: 'pu-6', tool: 'add_order_items', label: 'إضافة أصناف التوريد بالباركود', enabled: true, params: {} },
      { id: 'pu-7', tool: 'set_invoice_notes', label: 'كتابة ملاحظات التوريد', enabled: true, params: { template: 'JoeStore PURCHASE #{{orderNumber}} | {{notes}}' } },
      { id: 'pu-8', tool: 'save_invoice_f9', label: 'حفظ فاتورة الشراء بدون طباعة (F9)', enabled: true, params: { withoutPrint: true } },
      { id: 'pu-9', tool: 'new_invoice_f10', label: 'إغلاق / تجهيز شاشة جديدة (F10)', enabled: true, params: {} },
      { id: 'pu-10', tool: 'send_server_ack', label: 'إرسال تأكيد التوريد (ACK)', enabled: true, params: {} },
    ],
  },
  {
    id: 'stocktake_count',
    name: 'جرد مخزن فعلي (Joe Store → سهل)',
    description: 'يفتح تبويب «جرد مخزن | جديد» (تم التحقق منه لايف: يقبل الكمية الفعلية المطلقة ويحفظ سعر الشراء تلقائياً).',
    trigger: 'stocktake',
    enabled: true,
    steps: [
      { id: 'stk-1', tool: 'ensure_sahl_running', label: 'التأكد من تشغيل سهل', enabled: true, params: { waitSeconds: 20 } },
      { id: 'stk-2', tool: 'click_trial_button', label: 'الضغط على «تجربة سهل» لو ظاهر', enabled: true, params: { timeout: 10 } },
      { id: 'stk-3', tool: 'login_sahl', label: 'الدخول من شاشة تسجيل الدخول', enabled: true, params: { username: 'مدير النظام' } },
      { id: 'stk-4', tool: 'force_focus_sahl', label: 'رفع سهل فوق كل البرامج', enabled: true, params: { makeTopmost: true } },
      { id: 'stk-5', tool: 'open_tab', label: 'فتح تبويب جرد مخزن | جديد', enabled: true, params: { tab: 'stocktake' } },
      { id: 'stk-6', tool: 'add_order_items', label: 'إدخال الأصناف والكمية الفعلية للجرد', enabled: true, params: {} },
      { id: 'stk-7', tool: 'set_invoice_notes', label: 'كتابة رقم الجرد في الملاحظات', enabled: true, params: { template: 'JoeStore STOCKTAKE #{{orderNumber}} | {{notes}}' } },
      { id: 'stk-8', tool: 'save_invoice_f9', label: 'حفظ الجرد بدون طباعة (F9)', enabled: true, params: { withoutPrint: true } },
      { id: 'stk-9', tool: 'new_invoice_f10', label: 'إغلاق / تجهيز شاشة جديدة (F10)', enabled: true, params: {} },
      { id: 'stk-10', tool: 'send_server_ack', label: 'إرسال تأكيد الجرد (ACK)', enabled: true, params: {} },
    ],
  },
  {
    id: 'create_sahl_item',
    name: 'إضافة أصناف جديدة في سهل (Joe Store → سهل)',
    description: 'يفتح شاشة البضاعة ← جديد، يضيف أي صنف غير موجود بالاسم والباركود وسعر البيع (مع منع التكرار).',
    trigger: 'create_item',
    enabled: true,
    steps: [
      { id: 'ci-1', tool: 'ensure_sahl_running', label: 'التأكد من تشغيل سهل', enabled: true, params: { waitSeconds: 20 } },
      { id: 'ci-2', tool: 'click_trial_button', label: 'الضغط على «تجربة سهل» لو ظاهر', enabled: true, params: { timeout: 10 } },
      { id: 'ci-3', tool: 'login_sahl', label: 'الدخول من شاشة تسجيل الدخول', enabled: true, params: { username: 'مدير النظام' } },
      { id: 'ci-4', tool: 'force_focus_sahl', label: 'رفع سهل فوق كل البرامج', enabled: true, params: { makeTopmost: true } },
      { id: 'ci-5', tool: 'ensure_item', label: 'فحص وإنشاء الأصناف الجديدة في بطاقة البضاعة', enabled: true, params: {} },
      { id: 'ci-6', tool: 'send_server_ack', label: 'إرسال تأكيد الإنشاء (ACK)', enabled: true, params: {} },
    ],
  },
  {
    id: 'update_sahl_item',
    name: 'تعديل سعر أو بيانات صنف في سهل (Joe Store → سهل)',
    description: 'يفتح شاشة البضاعة، يطابق الصنف بالباركود أو الكود أو الاسم، ويعدّل سعر البيع أو الاسم أو حالة التفعيل.',
    trigger: 'update_item',
    enabled: true,
    steps: [
      { id: 'ui-1', tool: 'ensure_sahl_running', label: 'التأكد من تشغيل سهل', enabled: true, params: { waitSeconds: 20 } },
      { id: 'ui-2', tool: 'click_trial_button', label: 'الضغط على «تجربة سهل» لو ظاهر', enabled: true, params: { timeout: 10 } },
      { id: 'ui-3', tool: 'login_sahl', label: 'الدخول من شاشة تسجيل الدخول', enabled: true, params: { username: 'مدير النظام' } },
      { id: 'ui-4', tool: 'force_focus_sahl', label: 'رفع سهل فوق كل البرامج', enabled: true, params: { makeTopmost: true } },
      { id: 'ui-5', tool: 'update_item', label: 'تعديل سعر أو بيانات الصنف في بطاقة البضاعة', enabled: true, params: {} },
      { id: 'ui-6', tool: 'send_server_ack', label: 'إرسال تأكيد التعديل (ACK)', enabled: true, params: {} },
    ],
  },
  {
    id: 'delete_sahl_item',
    name: 'حذف صنف من سهل (Joe Store → سهل)',
    description: 'يفتح شاشة البضاعة ويحذف الصنف المطابق بالضبط؛ لو سهل رفض الحذف يحوّله تلقائياً إلى صنف غير نشط.',
    trigger: 'delete_item',
    enabled: true,
    steps: [
      { id: 'di-1', tool: 'ensure_sahl_running', label: 'التأكد من تشغيل سهل', enabled: true, params: { waitSeconds: 20 } },
      { id: 'di-2', tool: 'click_trial_button', label: 'الضغط على «تجربة سهل» لو ظاهر', enabled: true, params: { timeout: 10 } },
      { id: 'di-3', tool: 'login_sahl', label: 'الدخول من شاشة تسجيل الدخول', enabled: true, params: { username: 'مدير النظام' } },
      { id: 'di-4', tool: 'force_focus_sahl', label: 'رفع سهل فوق كل البرامج', enabled: true, params: { makeTopmost: true } },
      { id: 'di-5', tool: 'delete_item', label: 'حذف الصنف (أو تعطيله لو مرتبط بفواتير)', enabled: true, params: {} },
      { id: 'di-6', tool: 'send_server_ack', label: 'إرسال تأكيد الحذف (ACK)', enabled: true, params: {} },
    ],
  },
  {
    id: 'reverse_sahl_to_server',
    name: 'مزامنة عكسية (سهل → Joe Store)',
    description: 'يقرأ تغييرات البضاعة والفواتير والحسابات والخزينة من سهل ويرسلها لـ Joe Store بدون أي Loop.',
    trigger: 'schedule_reverse',
    enabled: true,
    steps: [
      { id: 'rv-1', tool: 'ensure_sahl_running', label: 'التأكد من تشغيل سهل', enabled: true, params: { waitSeconds: 20 } },
      { id: 'rv-2', tool: 'force_focus_sahl', label: 'رفع سهل فوق البرامج مؤقتاً', enabled: true, params: { makeTopmost: true } },
      { id: 'rv-3', tool: 'sync_items_from_sahl', label: 'قراءة كميات وأسعار البضاعة من سهل', enabled: true, params: {} },
      { id: 'rv-4', tool: 'sync_invoices_from_sahl', label: 'قراءة فواتير اليوم من سهل', enabled: true, params: {} },
      { id: 'rv-5', tool: 'sync_accounts_from_sahl', label: 'قراءة أرصدة العملاء (اختياري)', enabled: false, params: {} },
      { id: 'rv-6', tool: 'sync_treasury_from_sahl', label: 'قراءة حركات الخزينة (اختياري)', enabled: false, params: {} },
      { id: 'rv-7', tool: 'flush_reverse_outbox', label: 'رفع كل التغييرات إلى Joe Store', enabled: true, params: {} },
    ],
  },
  {
    id: 'purchase_return',
    name: 'مرتجع شراء لمورد (الجملة أو القطاعي)',
    description: 'يفتح فاتورة «مرتجع شراء | جديد» لرد بضاعة تالفة أو زائدة للمورد وخصمها من مخزون الفرع.',
    trigger: 'purchase_return',
    enabled: true,
    steps: [
      { id: 'pr-1', tool: 'ensure_sahl_running', label: 'التأكد من تشغيل سهل', enabled: true, params: { waitSeconds: 20 } },
      { id: 'pr-2', tool: 'click_trial_button', label: 'الضغط على «تجربة سهل» لو ظاهر', enabled: true, params: { timeout: 10 } },
      { id: 'pr-3', tool: 'login_sahl', label: 'الدخول من شاشة تسجيل الدخول', enabled: true, params: { username: 'مدير النظام' } },
      { id: 'pr-4', tool: 'force_focus_sahl', label: 'رفع سهل فوق كل البرامج', enabled: true, params: { makeTopmost: true } },
      { id: 'pr-5', tool: 'open_tab', label: 'فتح تبويب مرتجع شراء | جديد', enabled: true, params: { tab: 'purchase_return' } },
      { id: 'pr-6', tool: 'add_order_items', label: 'إضافة الأصناف المرتجعة للمورد', enabled: true, params: {} },
      { id: 'pr-7', tool: 'set_invoice_notes', label: 'كتابة ملاحظات مرتجع الشراء', enabled: true, params: { template: 'JoeStore PUR-RETURN #{{orderNumber}} | {{notes}}' } },
      { id: 'pr-8', tool: 'save_invoice_f9', label: 'حفظ مرتجع الشراء بدون طباعة (F9)', enabled: true, params: { withoutPrint: true } },
      { id: 'pr-9', tool: 'new_invoice_f10', label: 'إغلاق / تجهيز شاشة جديدة (F10)', enabled: true, params: {} },
      { id: 'pr-10', tool: 'send_server_ack', label: 'إرسال تأكيد مرتجع الشراء (ACK)', enabled: true, params: {} },
    ],
  },
  {
    id: 'stock_adjust',
    name: 'تسوية مخزن (عجز / تالف / هدية / زيادة)',
    description: 'يفتح تبويب «تسوية مخزن | جديد» لتسجيل فرق كميات (عجز أو زيادة) دون تغيير أسعار الشراء.',
    trigger: 'stock_adjust',
    enabled: true,
    steps: [
      { id: 'sa-1', tool: 'ensure_sahl_running', label: 'التأكد من تشغيل سهل', enabled: true, params: { waitSeconds: 20 } },
      { id: 'sa-2', tool: 'click_trial_button', label: 'الضغط على «تجربة سهل» لو ظاهر', enabled: true, params: { timeout: 10 } },
      { id: 'sa-3', tool: 'login_sahl', label: 'الدخول من شاشة تسجيل الدخول', enabled: true, params: { username: 'مدير النظام' } },
      { id: 'sa-4', tool: 'force_focus_sahl', label: 'رفع سهل فوق كل البرامج', enabled: true, params: { makeTopmost: true } },
      { id: 'sa-5', tool: 'open_tab', label: 'فتح تبويب تسوية مخزن | جديد', enabled: true, params: { tab: 'stock_adjust' } },
      { id: 'sa-6', tool: 'add_order_items', label: 'إدخال الأصناف والكمية للتسوية', enabled: true, params: {} },
      { id: 'sa-7', tool: 'set_invoice_notes', label: 'كتابة سبب التسوية', enabled: true, params: { template: 'JoeStore ADJUST #{{orderNumber}} | {{notes}}' } },
      { id: 'sa-8', tool: 'save_invoice_f9', label: 'حفظ التسوية بدون طباعة (F9)', enabled: true, params: { withoutPrint: true } },
      { id: 'sa-9', tool: 'new_invoice_f10', label: 'إغلاق / تجهيز شاشة جديدة (F10)', enabled: true, params: {} },
      { id: 'sa-10', tool: 'send_server_ack', label: 'إرسال تأكيد التسوية (ACK)', enabled: true, params: {} },
    ],
  },
  {
    id: 'transfer_out_wholesale',
    name: 'صرف تحويل داخلي من الجملة للقطاعي (حساب الشيخ)',
    description: 'يفتح فاتورة بيع في فرع الجملة على «حساب الشيخ» لخصم البضاعة المحوّلة للقطاعي (اختياري لو مش بتخصمها يدوياً).',
    trigger: 'transfer_out',
    enabled: true,
    steps: [
      { id: 'to-1', tool: 'ensure_sahl_running', label: 'التأكد من تشغيل سهل الجملة', enabled: true, params: { waitSeconds: 20 } },
      { id: 'to-2', tool: 'click_trial_button', label: 'الضغط على «تجربة سهل» لو ظاهر', enabled: true, params: { timeout: 10 } },
      { id: 'to-3', tool: 'login_sahl', label: 'الدخول من شاشة تسجيل الدخول', enabled: true, params: { username: 'مدير النظام' } },
      { id: 'to-4', tool: 'force_focus_sahl', label: 'رفع سهل فوق كل البرامج', enabled: true, params: { makeTopmost: true } },
      { id: 'to-5', tool: 'open_tab', label: 'فتح تبويب بيع | جديد (صرف تحويل)', enabled: true, params: { tab: 'sale' } },
      { id: 'to-6', tool: 'add_order_items', label: 'إضافة الأصناف المحوّلة بالباركود', enabled: true, params: {} },
      { id: 'to-7', tool: 'set_invoice_account', label: 'اختيار حساب التحويل الداخلي', enabled: true, params: { name: '{{customerName}}' } },
      { id: 'to-8', tool: 'set_invoice_notes', label: 'توثيق رقم التحويل الداخلي', enabled: true, params: { template: 'JoeStore TRANSFER-OUT #{{orderNumber}} | {{notes}}' } },
      { id: 'to-9', tool: 'save_invoice_f9', label: 'حفظ فاتورة الصرف بدون طباعة (F9)', enabled: true, params: { withoutPrint: true } },
      { id: 'to-10', tool: 'new_invoice_f10', label: 'تجهيز فاتورة جديدة (F10)', enabled: true, params: {} },
      { id: 'to-11', tool: 'send_server_ack', label: 'إرسال تأكيد صرف التحويل (ACK)', enabled: true, params: {} },
    ],
  },
  {
    id: 'transfer_in_retail',
    name: 'استلام تحويل داخلي في القطاعي من الجملة',
    description: 'يفتح فاتورة «شراء | جديد» في الفرع الأساسي لإضافة البضاعة المحوّلة من الجملة دون المساس بأسعار الجملة.',
    trigger: 'transfer_in',
    enabled: true,
    steps: [
      { id: 'ti-1', tool: 'ensure_sahl_running', label: 'التأكد من تشغيل سهل القطاعي', enabled: true, params: { waitSeconds: 20 } },
      { id: 'ti-2', tool: 'click_trial_button', label: 'الضغط على «تجربة سهل» لو ظاهر', enabled: true, params: { timeout: 10 } },
      { id: 'ti-3', tool: 'login_sahl', label: 'الدخول من شاشة تسجيل الدخول', enabled: true, params: { username: 'مدير النظام' } },
      { id: 'ti-4', tool: 'force_focus_sahl', label: 'رفع سهل فوق كل البرامج', enabled: true, params: { makeTopmost: true } },
      { id: 'ti-5', tool: 'open_tab', label: 'فتح تبويب شراء | جديد (استلام تحويل)', enabled: true, params: { tab: 'purchase' } },
      { id: 'ti-6', tool: 'add_order_items', label: 'إضافة الأصناف المستلمة بالباركود', enabled: true, params: {} },
      { id: 'ti-7', tool: 'set_invoice_notes', label: 'توثيق مصدر التحويل الداخلي', enabled: true, params: { template: 'JoeStore TRANSFER-IN #{{orderNumber}} | {{notes}}' } },
      { id: 'ti-8', tool: 'save_invoice_f9', label: 'حفظ فاتورة الاستلام بدون طباعة (F9)', enabled: true, params: { withoutPrint: true } },
      { id: 'ti-9', tool: 'new_invoice_f10', label: 'إغلاق / تجهيز شاشة جديدة (F10)', enabled: true, params: {} },
      { id: 'ti-10', tool: 'send_server_ack', label: 'إرسال تأكيد الاستلام (ACK)', enabled: true, params: {} },
    ],
  },
  {
    id: 'hourly_reconcile',
    name: 'المراجعة التلقائية كل ساعة (Supervisor)',
    description: 'يراجع كل أوردرات Joe Store خلال الساعة الماضية ويكتشف ويعيد جدولة أي عملية ناقصة أو متوقفة.',
    trigger: 'schedule_hourly',
    enabled: true,
    steps: [
      { id: 'hr-1', tool: 'run_reconcile', label: 'مراجعة أوردرات آخر ساعة واستعادة الناقص', enabled: true, params: { lookbackMinutes: 60 } },
      { id: 'hr-2', tool: 'ensure_sahl_running', label: 'التأكد من جاهزية سهل', enabled: true, params: { waitSeconds: 20 } },
    ],
  },
];

export const DEFAULT_SAHL_BRANCHES = [
  {
    id: 'retail_main',
    name: 'الفرع الأساسي (قطاعي / أونلاين)',
    role: 'primary_online',
    allow_online_orders: true,
    sync_catalog_items: true,
    merge_stock_to_store: true,
    merge_price_to_store: false,
    merge_customers: true,
    internal_accounts: ['حساب الشيخ', 'صاحب المحل', 'تحويل فرع الجملة', 'تحويل بين الفروع'],
    agent_ids: ['Abdo_lap_1', 'sahl-laptop-1'],
  },
  {
    id: 'wholesale',
    name: 'فرع الجملة (جملة وقطاعي)',
    role: 'inventory_only',
    allow_online_orders: false,
    sync_catalog_items: false,
    merge_stock_to_store: true,
    merge_price_to_store: false,
    merge_customers: true,
    internal_accounts: ['حساب الشيخ', 'صاحب المحل', 'تحويل الفرع الأساسي', 'تحويل بين الفروع'],
    agent_ids: [],
  },
];

export function normalizeEgyptianPhone(raw) {
  const digits = String(raw || '').replace(/\D+/g, '');
  if (!digits) return '';
  if (digits.startsWith('0020') && digits.length >= 13) return `0${digits.slice(4)}`;
  if (digits.startsWith('20') && digits.length === 12) return `0${digits.slice(2)}`;
  if (digits.length === 10 && digits.startsWith('1')) return `0${digits}`;
  return digits;
}

export function normalizeArabicName(raw) {
  return String(raw || '')
    .trim()
    .replace(/[\u064B-\u065F\u0670\u0640]/g, '')
    .replace(/[أإآٱ]/g, 'ا')
    .replace(/ى/g, 'ي')
    .replace(/ة/g, 'ه')
    .replace(/ؤ/g, 'و')
    .replace(/ئ/g, 'ي')
    .replace(/\s+/g, ' ')
    .toLowerCase();
}

export function isRealManufacturerBarcode(raw) {
  const s = String(raw || '').replace(/[\s\u200B-\u200D\uFEFF]+/g, '').trim();
  if (!s || s.length < 6) return false;
  const low = s.toLowerCase();
  if (low.startsWith('prod-') || low.startsWith('sku-') || low.startsWith('joe-') || low.startsWith('item-')) return false;
  return /^[0-9A-Za-z\-]+$/.test(s) && /\d{6,}/.test(s);
}

export function normalizeManufacturerBarcode(raw) {
  const s = String(raw || '').replace(/[\s\u200B-\u200D\uFEFF]+/g, '').trim();
  return isRealManufacturerBarcode(s) ? s : '';
}

function editDistance(a, b) {
  const s = String(a || '');
  const t = String(b || '');
  if (s === t) return 0;
  if (!s.length) return t.length;
  if (!t.length) return s.length;
  if (Math.abs(s.length - t.length) > 2) return 3;
  const prev = Array.from({ length: t.length + 1 }, (_, i) => i);
  const curr = new Array(t.length + 1);
  for (let i = 1; i <= s.length; i++) {
    curr[0] = i;
    for (let j = 1; j <= t.length; j++) {
      const cost = s[i - 1] === t[j - 1] ? 0 : 1;
      curr[j] = Math.min(prev[j] + 1, curr[j - 1] + 1, prev[j - 1] + cost);
    }
    for (let j = 0; j <= t.length; j++) prev[j] = curr[j];
  }
  return prev[t.length];
}

export function isInternalTransferAccount(accountName, branchCfg, globalAccounts = []) {
  const norm = normalizeArabicName(accountName);
  if (!norm) return false;
  const list = [
    ...(Array.isArray(branchCfg?.internal_accounts) ? branchCfg.internal_accounts : []),
    ...(Array.isArray(globalAccounts) ? globalAccounts : []),
    'حساب الشيخ',
    'صاحب المحل',
  ];
  return list.some((entry) => {
    const ne = normalizeArabicName(entry);
    return ne && (norm === ne || norm.includes(ne) || ne.includes(norm));
  });
}

export function resolveBranches(rawBranches) {
  if (!Array.isArray(rawBranches) || rawBranches.length === 0) {
    return DEFAULT_SAHL_BRANCHES.map((b) => ({ ...b, internal_accounts: [...b.internal_accounts], agent_ids: [...b.agent_ids] }));
  }
  return rawBranches.map((b, idx) => {
    const id = String(b?.id || (idx === 0 ? 'retail_main' : `branch_${idx + 1}`)).trim();
    const def = DEFAULT_SAHL_BRANCHES.find((d) => d.id === id) || DEFAULT_SAHL_BRANCHES[0];
    return {
      id,
      name: String(b?.name || def.name).trim(),
      role: ['primary_online', 'secondary_backup', 'inventory_only'].includes(String(b?.role || '')) ? String(b.role) : def.role,
      allow_online_orders: b?.allow_online_orders != null ? Boolean(b.allow_online_orders) : def.allow_online_orders,
      sync_catalog_items: b?.sync_catalog_items != null ? Boolean(b.sync_catalog_items) : Boolean(def.sync_catalog_items),
      merge_stock_to_store: b?.merge_stock_to_store != null ? Boolean(b.merge_stock_to_store) : def.merge_stock_to_store,
      merge_price_to_store: b?.merge_price_to_store != null ? Boolean(b.merge_price_to_store) : false,
      merge_customers: b?.merge_customers != null ? Boolean(b.merge_customers) : true,
      internal_accounts: Array.isArray(b?.internal_accounts) && b.internal_accounts.length
        ? b.internal_accounts.map((x) => String(x || '').trim()).filter(Boolean)
        : [...def.internal_accounts],
      agent_ids: Array.isArray(b?.agent_ids)
        ? Array.from(new Set(b.agent_ids.map((x) => String(x || '').trim()).filter(Boolean)))
        : [],
    };
  });
}

export function resolvePrimaryOnlineBranchId(cfg) {
  const branches = resolveBranches(cfg?.branches);
  const primary = branches.find((b) => b.role === 'primary_online' && b.allow_online_orders)
    || branches.find((b) => b.allow_online_orders)
    || branches[0];
  return primary?.id || 'retail_main';
}

export function resolveCatalogTargetBranchIds(cfg) {
  const branches = resolveBranches(cfg?.branches);
  const primaryId = resolvePrimaryOnlineBranchId(cfg);
  const extras = branches.filter((b) => b.id !== primaryId && b.sync_catalog_items).map((b) => b.id);
  return Array.from(new Set([primaryId, ...extras]));
}

export function syncReverseWorkflowStepFlags(workflows, reverseSync) {
  if (!Array.isArray(workflows) || !reverseSync || typeof reverseSync !== 'object') return workflows;
  let changed = false;
  const next = workflows.map((wf) => {
    if (!wf || wf.id !== 'reverse_sahl_to_server' || !Array.isArray(wf.steps)) return wf;
    const steps = wf.steps.map((st) => {
      if (st?.tool === 'sync_accounts_from_sahl' && reverseSync.watch_accounts_balance !== undefined) {
        const want = Boolean(reverseSync.watch_accounts_balance);
        if (Boolean(st.enabled) !== want) {
          changed = true;
          return { ...st, enabled: want };
        }
      }
      if (st?.tool === 'sync_treasury_from_sahl' && reverseSync.watch_treasury_moves !== undefined) {
        const want = Boolean(reverseSync.watch_treasury_moves);
        if (Boolean(st.enabled) !== want) {
          changed = true;
          return { ...st, enabled: want };
        }
      }
      return st;
    });
    return { ...wf, steps };
  });
  return changed ? next : workflows;
}

export function resolveBranchForAgent(cfg, agentOrMeta) {
  const branches = resolveBranches(cfg?.branches);
  const explicitId = typeof agentOrMeta === 'string'
    ? ''
    : String(agentOrMeta?.branch_id || agentOrMeta?.branchId || '').trim();
  if (explicitId && branches.some((b) => b.id === explicitId)) return explicitId;
  const agentId = typeof agentOrMeta === 'string'
    ? agentOrMeta.trim()
    : String(agentOrMeta?.agent_id || agentOrMeta?.agentId || '').trim();
  if (agentId) {
    const matched = branches.find((b) => b.agent_ids.includes(agentId));
    if (matched) return matched.id;
  }
  return resolvePrimaryOnlineBranchId(cfg);
}

export function matchCustomerIdentity(incoming, existingAliases) {
  const normName = normalizeArabicName(incoming?.name || incoming?.sahl_account_name || '');
  const normPhone = normalizeEgyptianPhone(incoming?.phone || incoming?.normalized_phone || '');
  const branchId = String(incoming?.branch_id || 'retail_main');
  const pool = Array.isArray(existingAliases) ? existingAliases : [];

  for (const row of pool) {
    if (row.branch_id === branchId && row.sahl_account_key === String(incoming?.account_key || '')) {
      return {
        canonical_customer_id: row.canonical_customer_id,
        match_status: row.match_status || 'auto_matched',
        conflict_reason: row.conflict_reason || '',
      };
    }
  }

  for (const row of pool) {
    const rn = normalizeArabicName(row.normalized_name || row.sahl_account_name || '');
    const rp = normalizeEgyptianPhone(row.normalized_phone || '');
    if (normPhone && rp && normPhone === rp && normName && rn && normName === rn) {
      return { canonical_customer_id: row.canonical_customer_id, match_status: 'auto_matched', conflict_reason: '' };
    }
    if (normPhone && rp && normPhone === rp && normName !== rn) {
      return {
        canonical_customer_id: row.canonical_customer_id,
        match_status: 'review_needed',
        conflict_reason: `نفس الموبايل (${normPhone}) باسم مختلف: «${row.sahl_account_name}» ≠ «${incoming?.name || ''}»`,
      };
    }
  }

  for (const row of pool) {
    const rn = normalizeArabicName(row.normalized_name || row.sahl_account_name || '');
    if (normName && rn && normName.length >= 5 && rn.length >= 5) {
      const dist = editDistance(normName, rn);
      if (dist === 0 && (!normPhone || !row.normalized_phone || normPhone !== row.normalized_phone)) {
        return {
          canonical_customer_id: row.canonical_customer_id,
          match_status: 'review_needed',
          conflict_reason: `نفس الاسم برقم موبايل مختلف/ناقص بين الفرعين: «${row.sahl_account_name}»`,
        };
      }
      if (dist > 0 && dist <= 2 && Math.max(normName.length, rn.length) >= 6) {
        return {
          canonical_customer_id: row.canonical_customer_id,
          match_status: 'review_needed',
          conflict_reason: `اسم متشابه بفارق حرف/حرفين بين الفرعين: «${row.sahl_account_name}» ≈ «${incoming?.name || ''}»`,
        };
      }
    }
  }

  return {
    canonical_customer_id: `cust-${randomUUID().slice(0, 12)}`,
    match_status: 'auto_matched',
    conflict_reason: '',
  };
}

export function buildDefaultSahlConfig() {
  return {
    enabled: true,
    agent_token: `jsa_${randomBytes(24).toString('hex')}`,
    poll_interval_seconds: 3,
    reconcile_interval_minutes: 60,
    idle_seconds_required: 0,
    unpaid_policy: 'credit',
    default_online_customer: 'عميل أونلاين Joe Store',
    save_without_print: true,
    sync_name_to_sahl: true,
    sahl_exe_path: 'C:\\SAHL\\Program\\Sahl.exe',
    sahl_user: 'مدير النظام',
    baseline_since_iso: new Date().toISOString(),
    force_foreground: true,
    lock_user_input: true,
    lock_mode: 'll_hook',
    max_lock_seconds: 90,
    show_lock_banner: true,
    stock_merge_mode: 'sum_enabled',
    internal_transfer_accounts: ['حساب الشيخ', 'صاحب المحل', 'تحويل بين الفروع'],
    branches: DEFAULT_SAHL_BRANCHES,
    agent_heartbeats: {},
    treasury_map: {
      cash: 'درج النقدية',
      cod: 'درج النقدية',
      paymob: 'بطاقة إئتمان',
      card: 'بطاقة إئتمان',
      vodafone_cash: 'الخزينة',
      instapay: 'الخزينة',
      bank: 'الخزينة',
    },
    treasury_fallbacks: ['بطاقة إئتمان', 'الخزينة', 'درج النقدية'],
    reverse_sync: {
      enabled: true,
      mode: 'ui_export',
      interval_seconds: 120,
      watch_items_stock: true,
      watch_items_price: false,
      watch_items_cost: true,
      watch_sales_invoices: true,
      watch_accounts_balance: false,
      watch_treasury_moves: false,
      auto_apply_stock_to_store: false,
      auto_apply_price_to_store: false,
      safety_buffer: 0,
      hide_when_zero: true,
      out_of_stock_mode: 'hide',
      echo_suppression_enabled: true,
      echo_window_seconds: 300,
      conflict_policy: 'sahl_wins',
    },
    workflows: DEFAULT_SAHL_WORKFLOWS,
    workflows_updated_at: new Date().toISOString(),
    agent_heartbeat: null,
  };
}

let sahlSchemaReady = null;
export async function ensureSahlDesktopTables(sql) {
  if (!sahlSchemaReady) {
    sahlSchemaReady = (async () => {
      await sql.query(`
        CREATE TABLE IF NOT EXISTS sahl_desktop_orders (
          id VARCHAR(80) PRIMARY KEY,
          order_id VARCHAR(120) NOT NULL,
          order_number VARCHAR(120) NOT NULL,
          action_type VARCHAR(32) NOT NULL DEFAULT 'sale',
          target_sahl_invoice VARCHAR(64),
          source VARCHAR(40) NOT NULL DEFAULT 'joe_store',
          customer_name VARCHAR(180) NOT NULL DEFAULT '',
          customer_phone VARCHAR(64) NOT NULL DEFAULT '',
          customer_address TEXT NOT NULL DEFAULT '',
          payment_method VARCHAR(40) NOT NULL DEFAULT 'paymob',
          total_amount NUMERIC(14,2) NOT NULL DEFAULT 0,
          paid_amount NUMERIC(14,2) NOT NULL DEFAULT 0,
          remaining_amount NUMERIC(14,2) NOT NULL DEFAULT 0,
          items_json JSONB NOT NULL DEFAULT '[]'::jsonb,
          notes TEXT NOT NULL DEFAULT '',
          status VARCHAR(24) NOT NULL DEFAULT 'pending',
          agent_id VARCHAR(80),
          claimed_at TIMESTAMPTZ,
          attempts INTEGER NOT NULL DEFAULT 0,
          sahl_invoice_number VARCHAR(64),
          sahl_account_name VARCHAR(180),
          last_error TEXT NOT NULL DEFAULT '',
          created_at TIMESTAMPTZ NOT NULL DEFAULT NOW(),
          updated_at TIMESTAMPTZ NOT NULL DEFAULT NOW(),
          synced_at TIMESTAMPTZ
        );
      `);
      await sql.query(`ALTER TABLE sahl_desktop_orders ADD COLUMN IF NOT EXISTS action_type VARCHAR(32) NOT NULL DEFAULT 'sale';`).catch(() => {});
      await sql.query(`ALTER TABLE sahl_desktop_orders ADD COLUMN IF NOT EXISTS target_sahl_invoice VARCHAR(64);`).catch(() => {});
      await sql.query(`ALTER TABLE sahl_desktop_orders ADD COLUMN IF NOT EXISTS branch_id VARCHAR(48) NOT NULL DEFAULT 'retail_main';`).catch(() => {});
      await sql.query(`DROP INDEX IF EXISTS idx_sahl_d_orders_order_id;`).catch(() => {});
      await sql.query(`DROP INDEX IF EXISTS idx_sahl_d_orders_order_action;`).catch(() => {});
      await sql.query(`CREATE UNIQUE INDEX IF NOT EXISTS idx_sahl_d_orders_order_action_branch ON sahl_desktop_orders (order_id, action_type, branch_id);`);
      await sql.query(`CREATE INDEX IF NOT EXISTS idx_sahl_d_orders_status ON sahl_desktop_orders (status, created_at);`);
      await sql.query(`CREATE INDEX IF NOT EXISTS idx_sahl_d_orders_branch ON sahl_desktop_orders (branch_id, status, created_at);`).catch(() => {});

      await sql.query(`
        CREATE TABLE IF NOT EXISTS sahl_desktop_events (
          event_id VARCHAR(120) PRIMARY KEY,
          branch_id VARCHAR(48) NOT NULL DEFAULT 'retail_main',
          entity_type VARCHAR(40) NOT NULL,
          entity_key VARCHAR(120) NOT NULL,
          event_kind VARCHAR(24) NOT NULL DEFAULT 'updated',
          origin VARCHAR(32) NOT NULL DEFAULT 'sahl_desktop',
          payload_json JSONB NOT NULL DEFAULT '{}'::jsonb,
          applied_to_store BOOLEAN NOT NULL DEFAULT FALSE,
          apply_note TEXT NOT NULL DEFAULT '',
          created_at TIMESTAMPTZ NOT NULL DEFAULT NOW(),
          applied_at TIMESTAMPTZ
        );
      `);
      await sql.query(`ALTER TABLE sahl_desktop_events ADD COLUMN IF NOT EXISTS branch_id VARCHAR(48) NOT NULL DEFAULT 'retail_main';`).catch(() => {});
      await sql.query(`CREATE INDEX IF NOT EXISTS idx_sahl_d_events_created ON sahl_desktop_events (created_at DESC);`);

      await sql.query(`
        CREATE TABLE IF NOT EXISTS sahl_desktop_audits (
          id VARCHAR(80) PRIMARY KEY,
          run_type VARCHAR(24) NOT NULL DEFAULT 'hourly',
          window_start TIMESTAMPTZ NOT NULL,
          window_end TIMESTAMPTZ NOT NULL,
          checked_orders INTEGER NOT NULL DEFAULT 0,
          queued_missing INTEGER NOT NULL DEFAULT 0,
          requeued_stuck INTEGER NOT NULL DEFAULT 0,
          requeued_failed INTEGER NOT NULL DEFAULT 0,
          already_synced INTEGER NOT NULL DEFAULT 0,
          still_pending INTEGER NOT NULL DEFAULT 0,
          still_failed INTEGER NOT NULL DEFAULT 0,
          summary TEXT NOT NULL DEFAULT '',
          details_json JSONB NOT NULL DEFAULT '{}'::jsonb,
          created_at TIMESTAMPTZ NOT NULL DEFAULT NOW()
        );
      `);

      await sql.query(`
        CREATE TABLE IF NOT EXISTS sahl_desktop_commands (
          id VARCHAR(80) PRIMARY KEY,
          branch_id VARCHAR(48) NOT NULL DEFAULT 'retail_main',
          kind VARCHAR(48) NOT NULL,
          payload_json JSONB NOT NULL DEFAULT '{}'::jsonb,
          status VARCHAR(24) NOT NULL DEFAULT 'pending',
          result_text TEXT NOT NULL DEFAULT '',
          created_at TIMESTAMPTZ NOT NULL DEFAULT NOW(),
          completed_at TIMESTAMPTZ
        );
      `);
      await sql.query(`ALTER TABLE sahl_desktop_commands ADD COLUMN IF NOT EXISTS branch_id VARCHAR(48) NOT NULL DEFAULT 'retail_main';`).catch(() => {});

      await sql.query(`
        CREATE TABLE IF NOT EXISTS sahl_branch_items (
          branch_id VARCHAR(48) NOT NULL,
          item_key VARCHAR(120) NOT NULL,
          manufacturer_barcode VARCHAR(80) NOT NULL DEFAULT '',
          internal_code VARCHAR(80) NOT NULL DEFAULT '',
          item_name TEXT NOT NULL DEFAULT '',
          product_id VARCHAR(120),
          stock_qty NUMERIC(14,3) NOT NULL DEFAULT 0,
          retail_price NUMERIC(14,2),
          avg_cost NUMERIC(14,2),
          last_purchase_cost NUMERIC(14,2),
          updated_at TIMESTAMPTZ NOT NULL DEFAULT NOW(),
          PRIMARY KEY (branch_id, item_key)
        );
      `);
      await sql.query(`ALTER TABLE sahl_branch_items ADD COLUMN IF NOT EXISTS last_purchase_cost NUMERIC(14,2);`).catch(() => {});

      await sql.query(`
        CREATE TABLE IF NOT EXISTS sahl_item_aliases (
          id VARCHAR(80) PRIMARY KEY,
          branch_id VARCHAR(48) NOT NULL,
          branch_item_key VARCHAR(120) NOT NULL,
          product_id VARCHAR(120) NOT NULL DEFAULT '',
          manufacturer_barcode VARCHAR(80) NOT NULL DEFAULT '',
          is_pooled_sku BOOLEAN NOT NULL DEFAULT FALSE,
          note TEXT NOT NULL DEFAULT '',
          updated_at TIMESTAMPTZ NOT NULL DEFAULT NOW(),
          UNIQUE (branch_id, branch_item_key, product_id)
        );
      `);
      await sql.query(`ALTER TABLE sahl_item_aliases ADD COLUMN IF NOT EXISTS is_pooled_sku BOOLEAN NOT NULL DEFAULT FALSE;`).catch(() => {});
      await sql.query(`ALTER TABLE sahl_item_aliases DROP CONSTRAINT IF EXISTS sahl_item_aliases_branch_id_branch_item_key_key;`).catch(() => {});
      await sql.query(`CREATE UNIQUE INDEX IF NOT EXISTS idx_sahl_item_aliases_branch_key_prod ON sahl_item_aliases (branch_id, branch_item_key, product_id);`).catch(() => {});

      await sql.query(`
        CREATE TABLE IF NOT EXISTS sahl_customer_aliases (
          id VARCHAR(80) PRIMARY KEY,
          canonical_customer_id VARCHAR(80) NOT NULL,
          branch_id VARCHAR(48) NOT NULL,
          sahl_account_key VARCHAR(120) NOT NULL,
          sahl_account_name VARCHAR(200) NOT NULL DEFAULT '',
          normalized_name VARCHAR(200) NOT NULL DEFAULT '',
          normalized_phone VARCHAR(40) NOT NULL DEFAULT '',
          match_status VARCHAR(24) NOT NULL DEFAULT 'auto_matched',
          conflict_reason TEXT NOT NULL DEFAULT '',
          updated_at TIMESTAMPTZ NOT NULL DEFAULT NOW(),
          UNIQUE (branch_id, sahl_account_key)
        );
      `);

      await sql.query(`
        CREATE TABLE IF NOT EXISTS sahl_branch_transfers (
          id VARCHAR(80) PRIMARY KEY,
          from_branch_id VARCHAR(48) NOT NULL,
          to_branch_id VARCHAR(48) NOT NULL,
          account_name VARCHAR(180) NOT NULL DEFAULT 'حساب الشيخ',
          source_invoice_no VARCHAR(64) NOT NULL DEFAULT '',
          dest_invoice_no VARCHAR(64) NOT NULL DEFAULT '',
          manufacturer_barcode VARCHAR(80) NOT NULL DEFAULT '',
          product_id VARCHAR(120),
          item_name TEXT NOT NULL DEFAULT '',
          qty NUMERIC(14,3) NOT NULL DEFAULT 0,
          unit_amount NUMERIC(14,2) NOT NULL DEFAULT 0,
          status VARCHAR(24) NOT NULL DEFAULT 'in_transit',
          note TEXT NOT NULL DEFAULT '',
          created_at TIMESTAMPTZ NOT NULL DEFAULT NOW(),
          received_at TIMESTAMPTZ
        );
      `);
    })().catch((err) => {
      sahlSchemaReady = null;
      throw err;
    });
  }
  return sahlSchemaReady;
}

export function mergeMissingDefaultWorkflows(existingWorkflows) {
  const list = Array.isArray(existingWorkflows) && existingWorkflows.length ? [...existingWorkflows] : [];
  if (!list.length) return { workflows: DEFAULT_SAHL_WORKFLOWS, added: true };
  const haveIds = new Set(list.map((w) => String(w?.id || '')));
  let added = false;
  for (const def of DEFAULT_SAHL_WORKFLOWS) {
    if (!haveIds.has(def.id)) {
      list.push(def);
      added = true;
    }
  }
  return { workflows: list, added };
}

export function computeLinkedEchoWindow(intervalSeconds) {
  const safeInterval = Math.max(15, Math.floor(Number(intervalSeconds) || 120));
  return Math.max(Math.ceil(safeInterval * 1.5), safeInterval + 60);
}

export function normalizeReverseSyncTiming(rev) {
  const src = rev && typeof rev === 'object' ? rev : {};
  const intervalSeconds = Math.max(15, Math.floor(Number(src.interval_seconds ?? 120) || 120));
  const minEcho = computeLinkedEchoWindow(intervalSeconds);
  const rawEcho = Math.floor(Number(src.echo_window_seconds ?? minEcho) || minEcho);
  const echoWindowSeconds = Math.max(minEcho, rawEcho);
  return {
    ...src,
    interval_seconds: intervalSeconds,
    echo_window_seconds: echoWindowSeconds,
  };
}

export function resolveSahlSyncSettings(rawSettings) {
  const defaults = buildDefaultSahlConfig();
  const existing = rawSettings?.sahl_sync_settings && typeof rawSettings.sahl_sync_settings === 'object'
    ? rawSettings.sahl_sync_settings
    : {};
  const mergedWf = mergeMissingDefaultWorkflows(existing.workflows);
  const reverseSync = normalizeReverseSyncTiming({ ...defaults.reverse_sync, ...(existing.reverse_sync || {}) });
  const syncedWorkflows = syncReverseWorkflowStepFlags(mergedWf.workflows, reverseSync);
  const workflowsChanged = mergedWf.added || syncedWorkflows !== mergedWf.workflows;
  return {
    ...defaults,
    ...existing,
    agent_token: String(existing.agent_token || defaults.agent_token),
    sync_name_to_sahl: existing.sync_name_to_sahl !== undefined ? Boolean(existing.sync_name_to_sahl) : true,
    treasury_map: { ...defaults.treasury_map, ...(existing.treasury_map || {}) },
    treasury_fallbacks: Array.isArray(existing.treasury_fallbacks) && existing.treasury_fallbacks.length
      ? existing.treasury_fallbacks
      : defaults.treasury_fallbacks,
    reverse_sync: reverseSync,
    stock_merge_mode: ['primary_only', 'sum_enabled', 'manual_review'].includes(String(existing.stock_merge_mode || ''))
      ? String(existing.stock_merge_mode)
      : defaults.stock_merge_mode,
    internal_transfer_accounts: Array.isArray(existing.internal_transfer_accounts) && existing.internal_transfer_accounts.length
      ? existing.internal_transfer_accounts.map((x) => String(x || '').trim()).filter(Boolean)
      : defaults.internal_transfer_accounts,
    branches: resolveBranches(existing.branches),
    agent_heartbeats: existing.agent_heartbeats && typeof existing.agent_heartbeats === 'object' ? existing.agent_heartbeats : {},
    workflows: syncedWorkflows,
    workflows_updated_at: workflowsChanged
      ? new Date().toISOString()
      : (existing.workflows_updated_at || defaults.workflows_updated_at),
  };
}

export function toPublicSahlConfig(cfg) {
  const copy = { ...cfg };
  copy.has_agent_token = Boolean(copy.agent_token);
  delete copy.agent_token;
  return copy;
}

export function mapJoePaymentMethod(raw) {
  const m = String(raw || '').trim().toLowerCase();
  if (m === 'credit_card' || m === 'paymob' || m === 'card' || m === 'online_card') return 'paymob';
  if (m === 'instapay') return 'instapay';
  if (m === 'vodafone_cash' || m === 'wallet' || m === 'orange_cash' || m === 'etisalat_cash') return 'vodafone_cash';
  if (m === 'bank' || m === 'bank_transfer') return 'bank';
  if (m === 'cod' || m === 'cash_on_delivery') return 'cod';
  if (m === 'cash') return 'cash';
  if (m === 'credit') return 'credit';
  return 'paymob';
}

function round2(n) {
  return Math.round(n * 100) / 100;
}

async function enrichItemsWithBranchAliases(sql, branchId, items, actionType) {
  if (!Array.isArray(items) || !items.length || actionType === 'create_item' || actionType === 'cancel_sale') {
    return { items, pooledNotes: [] };
  }
  const prodIds = Array.from(new Set(items.map((l) => String(l.productId || '').trim()).filter(Boolean)));
  const keySet = new Set();
  for (const l of items) {
    for (const k of [l.barcode, l.code, ...(Array.isArray(l.barcodes) ? l.barcodes : [])]) {
      const s = String(k || '').trim();
      if (s) keySet.add(s);
    }
  }
  const allKeys = Array.from(keySet);
  if (!prodIds.length && !allKeys.length) return { items, pooledNotes: [] };

  const aliasRows = await sql.query(
    `SELECT branch_item_key, product_id, manufacturer_barcode, COALESCE(is_pooled_sku, FALSE) AS is_pooled_sku
     FROM sahl_item_aliases
     WHERE branch_id = $1
       AND (
         (product_id <> '' AND product_id = ANY($2::text[]))
         OR (branch_item_key <> '' AND branch_item_key = ANY($3::text[]))
         OR (manufacturer_barcode <> '' AND manufacturer_barcode = ANY($3::text[]))
       )`,
    [String(branchId || 'retail_main'), prodIds, allKeys]
  ).catch(() => []);
  if (!Array.isArray(aliasRows) || !aliasRows.length) return { items, pooledNotes: [] };

  const pooledKeys = new Set();
  const keyToPids = new Map();
  for (const r of aliasRows) {
    const bk = String(r.branch_item_key || '').trim();
    const pid = String(r.product_id || '').trim();
    if (r.is_pooled_sku && bk) pooledKeys.add(bk);
    if (bk && pid) {
      if (!keyToPids.has(bk)) keyToPids.set(bk, new Set());
      keyToPids.get(bk).add(pid);
    }
  }
  for (const [bk, pidSet] of keyToPids.entries()) {
    if (pidSet.size > 1) pooledKeys.add(bk);
  }

  const pooledNotes = [];
  const enriched = items.map((line) => {
    const pid = String(line.productId || '').trim();
    const lineKeys = new Set([line.barcode, line.code, ...(Array.isArray(line.barcodes) ? line.barcodes : [])].map((x) => String(x || '').trim()).filter(Boolean));
    const matches = aliasRows.filter((r) => (
      (pid && String(r.product_id || '').trim() === pid)
      || (r.branch_item_key && lineKeys.has(String(r.branch_item_key).trim()))
      || (r.manufacturer_barcode && lineKeys.has(String(r.manufacturer_barcode).trim()))
    ));
    if (!matches.length) return line;
    const aliasKeys = [];
    let isPooled = false;
    for (const m of matches) {
      const bk = String(m.branch_item_key || '').trim();
      const mbc = String(m.manufacturer_barcode || '').trim();
      if (bk) aliasKeys.push(bk);
      if (mbc) aliasKeys.push(mbc);
      if (m.is_pooled_sku || (bk && pooledKeys.has(bk))) isPooled = true;
    }
    const mergedBarcodes = Array.from(new Set([...aliasKeys, line.barcode, ...(Array.isArray(line.barcodes) ? line.barcodes : [])].filter(Boolean)));
    if (isPooled && actionType === 'sale') {
      pooledNotes.push(`${line.name || pid}×${line.quantity}`);
    }
    return {
      ...line,
      barcode: aliasKeys[0] || line.barcode,
      barcodes: mergedBarcodes,
      ...(isPooled ? { isPooledSku: true } : {}),
    };
  });
  return { items: enriched, pooledNotes };
}

export async function isPooledBranchItem(sql, branchId, candidates, productId = '') {
  const cleanKeys = Array.from(new Set((Array.isArray(candidates) ? candidates : [candidates]).map((x) => String(x || '').trim()).filter(Boolean)));
  const cleanPid = String(productId || '').trim();
  if (!cleanKeys.length && !cleanPid) return false;
  const rows = await sql.query(
    `SELECT branch_item_key, product_id, manufacturer_barcode, COALESCE(is_pooled_sku, FALSE) AS is_pooled_sku
     FROM sahl_item_aliases
     WHERE branch_id = $1
       AND (
         ($2::text <> '' AND product_id = $2::text)
         OR (branch_item_key <> '' AND branch_item_key = ANY($3::text[]))
         OR (manufacturer_barcode <> '' AND manufacturer_barcode = ANY($3::text[]))
       )`,
    [String(branchId || 'retail_main'), cleanPid, cleanKeys]
  ).catch(() => []);
  if (!Array.isArray(rows) || !rows.length) return false;
  if (rows.some((r) => Boolean(r.is_pooled_sku))) return true;
  const targetBranchKeys = Array.from(new Set(rows.map((r) => String(r.branch_item_key || '').trim()).filter(Boolean)));
  if (!targetBranchKeys.length) return false;
  const peers = await sql.query(
    `SELECT branch_item_key, COUNT(DISTINCT NULLIF(product_id, ''))::int AS pid_cnt,
            BOOL_OR(COALESCE(is_pooled_sku, FALSE)) AS any_pooled
     FROM sahl_item_aliases
     WHERE branch_id = $1 AND branch_item_key = ANY($2::text[])
     GROUP BY branch_item_key`,
    [String(branchId || 'retail_main'), targetBranchKeys]
  ).catch(() => []);
  return (Array.isArray(peers) ? peers : []).some((p) => Boolean(p.any_pooled) || Number(p.pid_cnt || 0) > 1);
}

export async function enqueueOrderToSahlDesktop(sql, input) {
  await ensureSahlDesktopTables(sql);
  let items = (input.items || []).map((line) => {
    const p = line?.product && typeof line.product === 'object' ? line.product : {};
    const specs = p?.specs && typeof p.specs === 'object' ? p.specs : {};
    const pData = specs?.__product_data && typeof specs.__product_data === 'object' ? specs.__product_data : {};
    const pId = String(line?.productId || line?.product_id || p?.id || '').trim();
    const intlBc = String(specs['الباركود الدولي'] || '').trim();
    const sku = String(pData.sku || '').trim();
    const code = String(line?.code || pData.source_item_code || specs['كود الصنف'] || sku || '').trim();
    const barcode = String(line?.barcode || intlBc || sku || code || pId).trim();
    const barcodes = Array.from(new Set([barcode, ...(Array.isArray(line?.barcodes) ? line.barcodes : []), intlBc, sku, code, pId].filter(Boolean)));
    return {
      barcode,
      barcodes,
      code,
      productId: pId,
      name: String(line?.name || p?.name_ar || p?.name_en || pId).trim(),
      quantity: String(input.actionType || '') === 'stocktake'
        ? Math.max(0, Number(line?.quantity ?? 0))
        : Math.max(0.001, Number(line?.quantity || 1)),
      unitPrice: ['stocktake', 'update_item'].includes(String(input.actionType || '')) && Number(line?.unitPrice) === -1
        ? -1
        : Math.max(0, Number(line?.unitPrice ?? line?.price ?? p?.price ?? 0)),
      ...(line?.oldName ? { oldName: String(line.oldName).trim() } : {}),
      ...(line?.newName ? { newName: String(line.newName).trim() } : {}),
      ...(line?.oldBarcode ? { oldBarcode: String(line.oldBarcode).trim() } : {}),
      ...(line?.newBarcode ? { newBarcode: String(line.newBarcode).trim() } : {}),
      ...(line?.isActive !== undefined ? { isActive: Boolean(line.isActive) } : {}),
    };
  }).filter((l) => Boolean(l.barcode || l.productId));

  const validActions = new Set(['sale', 'cancel_sale', 'sales_return', 'purchase', 'purchase_return', 'stock_adjust', 'stocktake', 'create_item', 'update_item', 'delete_item']);
  const actionType = validActions.has(String(input.actionType || '')) ? String(input.actionType) : 'sale';
  const targetSahlInvoice = input.targetSahlInvoice ? String(input.targetSahlInvoice).trim().slice(0, 64) : null;
  const branchId = String(input.branchId || input.branch_id || 'retail_main').trim().slice(0, 48) || 'retail_main';

  if (!input.orderId || (actionType !== 'cancel_sale' && items.length === 0)) {
    return { queued: false, duplicate: false };
  }

  let finalNotes = String(input.notes || '');
  const enriched = await enrichItemsWithBranchAliases(sql, branchId, items, actionType);
  items = enriched.items;
  if (enriched.pooledNotes.length > 0 && actionType === 'sale') {
    const tag = `موديل مجمّع: ${enriched.pooledNotes.join(' ، ')}`;
    if (!finalNotes.includes(tag)) finalNotes = [finalNotes.trim(), tag].filter(Boolean).join(' | ');
  }

  const computedTotal = round2(items.reduce((s, l) => s + l.quantity * Math.max(0, l.unitPrice), 0));
  const totalAmount = input.totalAmount != null ? round2(input.totalAmount) : computedTotal;
  const paidAmount = input.paidAmount != null
    ? round2(Math.min(Math.max(0, input.paidAmount), totalAmount))
    : input.paymentMethod === 'credit'
      ? 0
      : input.remainingAmount != null
        ? round2(Math.max(0, totalAmount - Math.min(totalAmount, input.remainingAmount)))
        : totalAmount;
  const remainingAmount = input.remainingAmount != null
    ? round2(Math.max(0, Math.min(totalAmount, input.remainingAmount)))
    : round2(Math.max(0, totalAmount - paidAmount));

  const id = `sdo-${randomUUID().slice(0, 16)}`;
  const rows = await sql.query(
    `INSERT INTO sahl_desktop_orders (
       id, order_id, order_number, action_type, target_sahl_invoice, branch_id, source, customer_name, customer_phone, customer_address,
       payment_method, total_amount, paid_amount, remaining_amount, items_json, notes, status
     ) VALUES ($1,$2,$3,$4,$5,$6,$7,$8,$9,$10,$11,$12,$13,$14,$15::jsonb,$16,'pending')
     ON CONFLICT (order_id, action_type, branch_id) DO NOTHING
     RETURNING id, order_id, action_type, branch_id`,
    [
      id,
      String(input.orderId),
      String(input.orderNumber || input.orderId),
      actionType,
      targetSahlInvoice,
      branchId,
      String(input.source || 'joe_store'),
      String(input.customerName || ''),
      String(input.customerPhone || ''),
      String(input.customerAddress || ''),
      mapJoePaymentMethod(input.paymentMethod),
      totalAmount,
      paidAmount,
      remainingAmount,
      JSON.stringify(items),
      finalNotes,
    ]
  );
  if (rows.length > 0) return { queued: true, duplicate: false, id: rows[0].id, actionType, branchId };
  return { queued: false, duplicate: true, actionType, branchId };
}

export async function enqueueNewProductsToSahlDesktop(sql, products, cfg = null, options = {}) {
  const list = Array.isArray(products) ? products : [];
  if (!list.length) return { queued: 0, stockQueued: 0, branchId: null, jobs: [] };

  const excludeIds = options.excludeIds instanceof Set
    ? options.excludeIds
    : new Set(Array.isArray(options.excludeIds) ? options.excludeIds.map((x) => String(x || '').trim()).filter(Boolean) : []);
  const targetBranches = options.branchId
    ? [String(options.branchId).trim() || 'retail_main']
    : resolveCatalogTargetBranchIds(cfg || {});
  const branchId = targetBranches[0];
  const batchTag = String(options.batchTag || Date.now()).slice(-8);
  const chunkSize = Math.max(1, Math.min(80, Number(options.chunkSize) || 40));

  const mapped = [];
  for (const row of list) {
    if (!row || typeof row !== 'object') continue;
    const pid = String(row.id || '').trim();
    if (!pid || excludeIds.has(pid)) continue;
    const specs = row.specs && typeof row.specs === 'object' ? row.specs : {};
    const pData = specs.__product_data && typeof specs.__product_data === 'object' ? specs.__product_data : {};
    const intlBc = String(specs['الباركود الدولي'] || '').trim();
    const sku = String(pData.sku || '').trim();
    const code = String(pData.source_item_code || specs['كود الصنف'] || sku || '').trim();
    const barcode = String(intlBc || sku || code || pid).trim();
    const barcodes = Array.from(new Set([barcode, intlBc, sku, code, pid].filter(Boolean)));
    const name = String(row.name_ar || row.name_en || pid).trim();
    const unitPrice = Math.max(0, Number(row.price ?? 0));
    const rawQty = Number(row.stock_quantity ?? row.stock ?? 0);
    const initialStock = Number.isFinite(rawQty) && rawQty > 0 ? Math.floor(rawQty) : 0;
    mapped.push({
      barcode,
      barcodes,
      code,
      productId: pid,
      name,
      quantity: 1,
      unitPrice,
      initialStock,
    });
  }

  if (!mapped.length) return { queued: 0, stockQueued: 0, branchId, branchIds: targetBranches, jobs: [] };

  let queued = 0;
  let stockQueued = 0;
  const jobs = [];
  for (const targetBranchId of targetBranches) {
    const isPrimary = targetBranchId === branchId;
    for (let i = 0; i < mapped.length; i += chunkSize) {
      const chunk = mapped.slice(i, i + chunkSize);
      const suffix = mapped.length > chunkSize ? `-${Math.floor(i / chunkSize) + 1}` : '';
      const createOrderId = chunk.length === 1
        ? `ITEM-AUTO-${chunk[0].productId}-${batchTag}`
        : `ITEM-AUTO-BATCH-${batchTag}${suffix}`;
      const createOrderNum = chunk.length === 1 ? `NEW-${batchTag}` : `NEW-${batchTag}${suffix}`;
      const createRes = await enqueueOrderToSahlDesktop(sql, {
        orderId: createOrderId,
        orderNumber: createOrderNum,
        actionType: 'create_item',
        branchId: targetBranchId,
        source: 'auto_new_product',
        notes: chunk.length === 1
          ? `إضافة صنف جديد تلقائياً من Joe Store: ${chunk[0].name}`
          : `إضافة ${chunk.length} أصناف جديدة تلقائياً من Joe Store`,
        items: chunk.map(({ initialStock: _qty, ...line }) => line),
      });
      if (createRes?.queued && isPrimary) queued += chunk.length;
      jobs.push(createRes);

      const withStock = isPrimary ? chunk.filter((x) => x.initialStock > 0) : [];
      if (withStock.length > 0) {
        const stkOrderId = withStock.length === 1
          ? `STK-AUTO-${withStock[0].productId}-${batchTag}`
          : `STK-AUTO-BATCH-${batchTag}${suffix}`;
        const stkOrderNum = withStock.length === 1 ? `STK-${batchTag}` : `STK-${batchTag}${suffix}`;
        const stkRes = await enqueueOrderToSahlDesktop(sql, {
          orderId: stkOrderId,
          orderNumber: stkOrderNum,
          actionType: 'stocktake',
          branchId: targetBranchId,
          source: 'auto_new_product_stock',
          notes: withStock.length === 1
            ? `كمية افتتاحية تلقائية للصنف الجديد: ${withStock[0].name}`
            : `كميات افتتاحية تلقائية لـ ${withStock.length} أصناف جديدة`,
          items: withStock.map((x) => ({
            barcode: x.barcode,
            barcodes: x.barcodes,
            code: x.code,
            productId: x.productId,
            name: x.name,
            quantity: x.initialStock,
            unitPrice: -1,
          })),
        });
        if (stkRes?.queued) stockQueued += withStock.length;
        jobs.push(stkRes);
      }
    }
  }

  return { queued, stockQueued, branchId, branchIds: targetBranches, jobs };
}

export async function enqueueProductUpdatesToSahlDesktop(sql, changes, cfg = null, options = {}) {
  const list = Array.isArray(changes) ? changes : [];
  if (!list.length) return { queued: 0, branchId: null, jobs: [] };

  const targetBranches = options.branchId
    ? [String(options.branchId).trim() || 'retail_main']
    : resolveCatalogTargetBranchIds(cfg || {});
  const branchId = targetBranches[0];
  const syncNameToSahl = cfg?.sync_name_to_sahl !== false;
  const batchTag = String(options.batchTag || Date.now()).slice(-8);
  const chunkSize = Math.max(1, Math.min(80, Number(options.chunkSize) || 40));

  const items = [];
  for (const ch of list) {
    if (!ch || typeof ch !== 'object') continue;
    const before = ch.before && typeof ch.before === 'object' ? ch.before : {};
    const after = ch.after && typeof ch.after === 'object' ? ch.after : {};
    const pid = String(after.id || before.id || '').trim();
    if (!pid) continue;

    const priceChanged = after.price != null && Number.isFinite(Number(after.price)) && Number(after.price) !== Number(before.price);
    const oldName = String(before.name_ar || before.name_en || '').trim();
    const afterName = String(after.name_ar || after.name_en || oldName || pid).trim();
    const nameChanged = syncNameToSahl && Boolean(afterName && oldName && afterName !== oldName);
    const activeChanged = after.is_active !== undefined && before.is_active !== undefined && Boolean(after.is_active) !== Boolean(before.is_active);
    const beforeSpecs = before.specs && typeof before.specs === 'object' ? before.specs : {};
    const afterSpecs = after.specs && typeof after.specs === 'object' ? after.specs : {};
    const oldIntlBc = String(beforeSpecs['الباركود الدولي'] || '').trim();
    const newIntlBc = String(afterSpecs['الباركود الدولي'] || '').trim();
    const barcodeChanged = Boolean(newIntlBc && newIntlBc !== oldIntlBc);
    if (!priceChanged && !nameChanged && !activeChanged && !barcodeChanged) continue;

    const specs = Object.keys(afterSpecs).length ? afterSpecs : beforeSpecs;
    const pData = specs.__product_data && typeof specs.__product_data === 'object' ? specs.__product_data : {};
    const intlBc = String(newIntlBc || oldIntlBc || '').trim();
    const sku = String(pData.sku || '').trim();
    const code = String(pData.source_item_code || specs['كود الصنف'] || sku || '').trim();
    const barcode = String(intlBc || sku || code || pid).trim();
    const barcodes = Array.from(new Set([oldIntlBc, barcode, intlBc, sku, code, pid].filter(Boolean)));
    items.push({
      barcode,
      barcodes,
      code,
      productId: pid,
      name: oldName || afterName,
      oldName: oldName || afterName,
      ...(nameChanged ? { newName: afterName } : {}),
      ...(barcodeChanged ? { oldBarcode: oldIntlBc || sku || code || pid, newBarcode: newIntlBc } : {}),
      quantity: 1,
      unitPrice: priceChanged ? Math.max(0, Number(after.price)) : -1,
      ...(activeChanged ? { isActive: Boolean(after.is_active) } : {}),
    });
  }

  if (!items.length) return { queued: 0, branchId, branchIds: targetBranches, jobs: [] };

  let queued = 0;
  const jobs = [];
  for (const targetBranchId of targetBranches) {
    const isPrimary = targetBranchId === branchId;
    for (let i = 0; i < items.length; i += chunkSize) {
      const chunk = items.slice(i, i + chunkSize);
      const suffix = items.length > chunkSize ? `-${Math.floor(i / chunkSize) + 1}` : '';
      const orderId = chunk.length === 1
        ? `UPD-AUTO-${chunk[0].productId}-${batchTag}`
        : `UPD-AUTO-BATCH-${batchTag}${suffix}`;
      const res = await enqueueOrderToSahlDesktop(sql, {
        orderId,
        orderNumber: `UPD-${batchTag}${suffix}`,
        actionType: 'update_item',
        branchId: targetBranchId,
        source: 'auto_product_update',
        notes: chunk.length === 1
          ? `تعديل تلقائي من Joe Store: ${chunk[0].newName || chunk[0].name}`
          : `تعديل أسعار/بيانات ${chunk.length} أصناف تلقائياً من Joe Store`,
        items: chunk,
      });
      if (res?.queued && isPrimary) queued += chunk.length;
      jobs.push(res);
    }
  }
  return { queued, branchId, branchIds: targetBranches, jobs };
}

export async function enqueueBarcodeUpdateToSahlDesktop(sql, input = {}) {
  const pid = String(input.productId || '').trim();
  const newBarcode = String(input.newBarcode || '').trim();
  if (!pid || !newBarcode) return { queued: false, branchId: null };

  const branchId = String(input.branchId || 'retail_main').trim() || 'retail_main';
  const oldBarcode = String(input.oldBarcode || '').trim();
  const sku = String(input.sku || '').trim();
  const code = String(input.code || sku || '').trim();
  const name = String(input.name || pid).trim();
  const batchTag = String(Date.now()).slice(-8);
  const barcodes = Array.from(new Set([oldBarcode, newBarcode, sku, code, pid].filter(Boolean)));

  return enqueueOrderToSahlDesktop(sql, {
    orderId: `UPD-BC-${pid}-${batchTag}`,
    orderNumber: `BC-${batchTag}`,
    actionType: 'update_item',
    branchId,
    source: 'admin_barcode_update',
    notes: oldBarcode && oldBarcode !== newBarcode
      ? `تعديل باركود الصنف «${name}»: ${oldBarcode} ← ${newBarcode}`
      : `إضافة باركود للصنف «${name}»: ${newBarcode}`,
    items: [{
      barcode: oldBarcode || sku || code || newBarcode,
      barcodes,
      code,
      productId: pid,
      name,
      oldBarcode: oldBarcode || sku || code || pid,
      newBarcode,
      quantity: 1,
      unitPrice: -1,
    }],
  });
}

export async function enqueueProductDeleteToSahlDesktop(sql, productRow, cfg = null, options = {}) {
  const pid = String(productRow?.id || '').trim();
  if (!pid) return { queued: false, branchId: null };

  const targetBranches = options.branchId
    ? [String(options.branchId).trim() || 'retail_main']
    : resolveCatalogTargetBranchIds(cfg || {});
  const batchTag = String(options.batchTag || Date.now()).slice(-8);
  const specs = productRow?.specs && typeof productRow.specs === 'object' ? productRow.specs : {};
  const pData = specs.__product_data && typeof specs.__product_data === 'object' ? specs.__product_data : {};
  const intlBc = String(specs['الباركود الدولي'] || '').trim();
  const sku = String(pData.sku || '').trim();
  const code = String(pData.source_item_code || specs['كود الصنف'] || sku || '').trim();
  const barcode = String(intlBc || sku || code || pid).trim();
  const barcodes = Array.from(new Set([barcode, intlBc, sku, code, pid].filter(Boolean)));
  const name = String(productRow?.name_ar || productRow?.name_en || pid).trim();

  await ensureSahlDesktopTables(sql);
  // Queue delete_item jobs BEFORE wiping sahl_item_aliases so each branch receives its real alias key
  const jobs = [];
  for (const targetBranchId of targetBranches) {
    const job = await enqueueOrderToSahlDesktop(sql, {
      orderId: `DEL-AUTO-${pid}-${batchTag}`,
      orderNumber: `DEL-${batchTag}`,
      actionType: 'delete_item',
      branchId: targetBranchId,
      source: 'auto_product_delete',
      notes: `حذف تلقائي من Joe Store: ${name} (مع تحويله لغير نشط لو مرتبط بفواتير)`,
      items: [{
        barcode,
        barcodes,
        code,
        productId: pid,
        name,
        quantity: 1,
        unitPrice: 0,
      }],
    });
    jobs.push(job);
  }
  // Clean orphaned links in Joe Store so deleted products never linger in branch mappings
  await sql.query(`UPDATE sahl_branch_items SET product_id = NULL, updated_at = NOW() WHERE product_id = $1`, [pid]).catch(() => {});
  await sql.query(`DELETE FROM sahl_item_aliases WHERE product_id = $1`, [pid]).catch(() => {});

  return jobs.length === 1 ? jobs[0] : { ...jobs[0], branchIds: targetBranches, jobs };
}

function normalizeQueueLine(line, actionType = 'sale') {
  const p = line?.product && typeof line.product === 'object' ? line.product : {};
  const specs = p?.specs && typeof p.specs === 'object' ? p.specs : {};
  const pData = specs?.__product_data && typeof specs.__product_data === 'object' ? specs.__product_data : {};
  const pId = String(line?.productId || line?.product_id || p?.id || '').trim();
  const intlBc = String(specs['الباركود الدولي'] || '').trim();
  const sku = String(pData.sku || '').trim();
  const code = String(line?.code || pData.source_item_code || specs['كود الصنف'] || sku || '').trim();
  const barcode = String(line?.barcode || intlBc || sku || code || pId).trim();
  const barcodes = Array.from(new Set([barcode, ...(Array.isArray(line?.barcodes) ? line.barcodes : []), intlBc, sku, code, pId].filter(Boolean)));
  return {
    barcode,
    barcodes,
    code,
    productId: pId,
    name: String(line?.name || p?.name_ar || p?.name_en || pId).trim(),
    quantity: actionType === 'stocktake'
      ? Math.max(0, Number(line?.quantity ?? 0))
      : Math.max(0.001, Number(line?.quantity || 1)),
    unitPrice: Math.max(0, Number(line?.unitPrice ?? line?.price ?? p?.price ?? 0)),
  };
}

/**
 * Splits a customer sale order across retail_main first, overflowing only the
 * shortage to wholesale (and any other enabled stock branches) when retail_main
 * does not have enough available units (snapshot minus pending/claimed sales).
 */
export async function splitOrderItemsAcrossBranches(sql, rawItems, cfg) {
  const primaryBranchId = resolvePrimaryOnlineBranchId(cfg);
  const items = (Array.isArray(rawItems) ? rawItems : [])
    .map((l) => normalizeQueueLine(l, 'sale'))
    .filter((l) => Boolean(l.barcode || l.productId));
  if (!items.length) return [];

  const branches = resolveBranches(cfg?.branches);
  const mode = String(cfg?.stock_merge_mode || 'sum_enabled');
  const overflowBranchIds = mode === 'sum_enabled'
    ? branches.filter((b) => b.id !== primaryBranchId && b.merge_stock_to_store !== false).map((b) => b.id)
    : [];
  if (!overflowBranchIds.length) {
    return [{ branchId: primaryBranchId, items }];
  }

  const allBranches = [primaryBranchId, ...overflowBranchIds];
  const candSet = new Set();
  for (const it of items) {
    for (const k of [it.productId, it.barcode, it.code, ...(it.barcodes || [])]) {
      const s = String(k || '').trim();
      if (s) candSet.add(s);
    }
  }
  const allKeys = Array.from(candSet);

  const branchSnapRows = allKeys.length
    ? await sql.query(
      `SELECT branch_id, item_key, manufacturer_barcode, internal_code, product_id, stock_qty
       FROM sahl_branch_items
       WHERE branch_id = ANY($1::text[])
         AND (
           product_id = ANY($2::text[])
           OR item_key = ANY($2::text[])
           OR (manufacturer_barcode <> '' AND manufacturer_barcode = ANY($2::text[]))
           OR (internal_code <> '' AND internal_code = ANY($2::text[]))
         )`,
      [allBranches, allKeys]
    ).catch(() => [])
    : [];

  const pendingSaleRows = await sql.query(
    `SELECT branch_id, items_json
     FROM sahl_desktop_orders
     WHERE action_type = 'sale' AND status IN ('pending', 'claimed')
       AND COALESCE(branch_id, 'retail_main') = ANY($1::text[])`,
    [allBranches]
  ).catch(() => []);

  const matchesLine = (row, line) => {
    const keys = new Set([line.productId, line.barcode, line.code, ...(line.barcodes || [])].filter(Boolean));
    return [row.product_id, row.item_key, row.manufacturer_barcode, row.internal_code]
      .map((v) => String(v || '').trim())
      .some((v) => v && keys.has(v));
  };

  const getPendingQty = (branchId, line) => {
    const keys = new Set([line.productId, line.barcode, line.code, ...(line.barcodes || [])].filter(Boolean));
    let reserved = 0;
    for (const ord of Array.isArray(pendingSaleRows) ? pendingSaleRows : []) {
      if (String(ord.branch_id || 'retail_main') !== branchId) continue;
      const ordItems = Array.isArray(ord.items_json) ? ord.items_json : [];
      for (const oit of ordItems) {
        const match = [oit?.productId, oit?.barcode, oit?.code, ...(Array.isArray(oit?.barcodes) ? oit.barcodes : [])]
          .map((v) => String(v || '').trim())
          .some((v) => v && keys.has(v));
        if (match) reserved += Math.max(0, Number(oit?.quantity || 0));
      }
    }
    return reserved;
  };

  const buckets = new Map();
  const pushTo = (bId, line, qty) => {
    if (qty <= 1e-6) return;
    if (!buckets.has(bId)) buckets.set(bId, []);
    buckets.get(bId).push({ ...line, quantity: Math.round(qty * 1000) / 1000 });
  };

  for (const line of items) {
    const availByBranch = new Map();
    let hasAnySnapshot = false;
    for (const bId of allBranches) {
      const matched = (Array.isArray(branchSnapRows) ? branchSnapRows : [])
        .find((r) => String(r.branch_id) === bId && matchesLine(r, line));
      if (matched) {
        hasAnySnapshot = true;
        const rawQty = Math.max(0, Number(matched.stock_qty || 0));
        const reserved = getPendingQty(bId, line);
        availByBranch.set(bId, Math.max(0, rawQty - reserved));
      } else {
        availByBranch.set(bId, null);
      }
    }

    if (!hasAnySnapshot) {
      pushTo(primaryBranchId, line, line.quantity);
      continue;
    }

    let remaining = Number(line.quantity || 0);
    for (const bId of allBranches) {
      if (remaining <= 1e-6) break;
      const avail = availByBranch.get(bId);
      if (avail == null || avail <= 0) continue;
      const take = Math.min(remaining, avail);
      pushTo(bId, line, take);
      remaining = Math.round((remaining - take) * 1000) / 1000;
    }
    if (remaining > 1e-6) {
      // Fallback: keep uncovered remainder on primary branch so no paid item is dropped
      const existingPrimary = buckets.get(primaryBranchId);
      const sameLine = existingPrimary?.find((x) => x.barcode === line.barcode && x.productId === line.productId);
      if (sameLine) sameLine.quantity = Math.round((sameLine.quantity + remaining) * 1000) / 1000;
      else pushTo(primaryBranchId, line, remaining);
    }
  }

  return allBranches
    .filter((bId) => buckets.has(bId) && buckets.get(bId).length > 0)
    .map((bId) => ({ branchId: bId, items: buckets.get(bId) }));
}

export async function enqueueSplitOrderToSahlDesktop(sql, input, cfg) {
  await ensureSahlDesktopTables(sql);
  const actionType = String(input?.actionType || 'sale').trim();
  if (actionType !== 'sale' || (input?.branchId && input.branchId !== 'auto')) {
    const single = await enqueueOrderToSahlDesktop(sql, input);
    return { ...single, split: false, jobs: [single] };
  }

  const allocations = await splitOrderItemsAcrossBranches(sql, input.items || [], cfg);
  if (!allocations.length) return { queued: false, duplicate: false, split: false, jobs: [] };
  if (allocations.length === 1) {
    const one = await enqueueOrderToSahlDesktop(sql, { ...input, branchId: allocations[0].branchId, items: allocations[0].items });
    return { ...one, split: false, jobs: [one] };
  }

  const totalItemsSum = round2(
    allocations.reduce((s, a) => s + a.items.reduce((ls, l) => ls + l.quantity * l.unitPrice, 0), 0)
  );
  const totalAmount = input.totalAmount != null ? round2(Number(input.totalAmount)) : totalItemsSum;
  let leftToPay = input.paidAmount != null
    ? round2(Math.min(Math.max(0, Number(input.paidAmount)), totalAmount))
    : input.paymentMethod === 'credit'
      ? 0
      : input.remainingAmount != null
        ? round2(Math.max(0, totalAmount - Math.min(totalAmount, Number(input.remainingAmount))))
        : totalAmount;

  const summaryParts = allocations.map((a) => {
    const qtySum = Math.round(a.items.reduce((s, l) => s + l.quantity, 0) * 1000) / 1000;
    return `${a.branchId === 'wholesale' ? 'الجملة' : 'القطاعي'} (${qtySum})`;
  });
  const splitNote = `توزيع تلقائي: ${summaryParts.join(' + ')}`;

  const jobs = [];
  for (let i = 0; i < allocations.length; i++) {
    const alloc = allocations[i];
    const branchTotal = round2(alloc.items.reduce((s, l) => s + l.quantity * l.unitPrice, 0));
    const paidAmount = round2(Math.min(leftToPay, branchTotal));
    leftToPay = round2(Math.max(0, leftToPay - paidAmount));
    const remainingAmount = round2(Math.max(0, branchTotal - paidAmount));
    const job = await enqueueOrderToSahlDesktop(sql, {
      ...input,
      branchId: alloc.branchId,
      items: alloc.items,
      totalAmount: branchTotal,
      paidAmount,
      remainingAmount,
      notes: [String(input.notes || '').trim(), splitNote].filter(Boolean).join(' | '),
    });
    jobs.push({ ...job, totalAmount: branchTotal, paidAmount, remainingAmount });
  }
  return {
    queued: jobs.some((j) => j.queued),
    duplicate: jobs.every((j) => j.duplicate),
    split: true,
    jobs,
  };
}

/**
 * Called whenever an order is cancelled on Joe Store (by customer, WhatsApp, admin, or delivery refusal):
 * Handles both single-branch and split multi-branch orders across retail_main and wholesale!
 * - Pending / failed branch sales are marked 'skipped' immediately.
 * - Synced / claimed branch sales get a branch-scoped 'cancel_sale' job with their own Sahl invoice number.
 */
export async function enqueueCancelToSahlDesktop(sql, input) {
  await ensureSahlDesktopTables(sql);
  const rawOrderId = String(input?.orderId || '').trim();
  const rawOrderNumber = String(input?.orderNumber || '').trim();
  if (!rawOrderId && !rawOrderNumber) return { action: 'noop' };

  const saleRows = await sql.query(
    `SELECT * FROM sahl_desktop_orders
     WHERE action_type = 'sale' AND (order_id = $1 OR order_number = $2)
     ORDER BY created_at DESC`,
    [rawOrderId || rawOrderNumber, rawOrderNumber || rawOrderId]
  );
  if (!saleRows.length) return { action: 'not_queued_yet' };

  const results = [];
  for (const sale of saleRows) {
    if (sale.status === 'pending' || sale.status === 'failed') {
      await sql.query(
        `UPDATE sahl_desktop_orders
         SET status='skipped', last_error=$2, updated_at=NOW()
         WHERE id=$1 AND status IN ('pending', 'failed')`,
        [sale.id, `تم إلغاء الطلب على الموقع قبل تسجيله في سهل (${String(input?.reason || 'إلغاء')})`.slice(0, 400)]
      );
      results.push({ action: 'skipped_unsynced', orderId: sale.order_id, branchId: sale.branch_id || 'retail_main' });
      continue;
    }

    if (sale.status === 'skipped') {
      results.push({ action: 'already_skipped', orderId: sale.order_id, branchId: sale.branch_id || 'retail_main' });
      continue;
    }

    const targetInv = sale.sahl_invoice_number ? String(sale.sahl_invoice_number).trim() : null;
    const items = Array.isArray(sale.items_json) && sale.items_json.length
      ? sale.items_json
      : (Array.isArray(input?.items) ? input.items : []);

    const queued = await enqueueOrderToSahlDesktop(sql, {
      orderId: sale.order_id,
      orderNumber: sale.order_number,
      actionType: 'cancel_sale',
      targetSahlInvoice: targetInv,
      branchId: sale.branch_id || 'retail_main',
      source: input?.source || 'joe_store_cancel',
      customerName: input?.customerName || sale.customer_name || '',
      customerPhone: input?.customerPhone || sale.customer_phone || '',
      customerAddress: sale.customer_address || '',
      paymentMethod: sale.payment_method || 'credit',
      totalAmount: Number(sale.total_amount || 0),
      paidAmount: Number(sale.paid_amount || 0),
      remainingAmount: Number(sale.remaining_amount || 0),
      notes: String(input?.reason || 'إلغاء الطلب من موقع Joe Store').slice(0, 400),
      items,
    });
    results.push({ action: queued.queued ? 'queued_cancel' : 'cancel_already_queued', targetSahlInvoice: targetInv, ...queued });
  }

  if (results.length === 1) return results[0];
  const anyQueued = results.some((r) => r.action === 'queued_cancel');
  const allSkipped = results.every((r) => r.action === 'skipped_unsynced' || r.action === 'already_skipped');
  return {
    action: anyQueued ? 'queued_cancel' : allSkipped ? 'skipped_unsynced' : results[0].action,
    targetSahlInvoice: results.find((r) => r.targetSahlInvoice)?.targetSahlInvoice || null,
    results,
  };
}

export async function reconcileSahlDesktopHour(sql, cfg, opts = {}) {
  await ensureSahlDesktopTables(sql);
  const runType = opts.runType === 'manual' ? 'manual' : 'hourly';
  const lookbackMinutes = Math.min(24 * 60 * 7, Math.max(5, Number(opts.lookbackMinutes || 60)));
  const windowEnd = new Date();
  let windowStart = new Date(windowEnd.getTime() - lookbackMinutes * 60_000);
  if (cfg?.baseline_since_iso && runType === 'hourly') {
    const baseDt = new Date(cfg.baseline_since_iso);
    if (!Number.isNaN(baseDt.getTime()) && baseDt > windowStart) windowStart = baseDt;
  }

  const ordRows = await sql.query(
    `SELECT id, order_number, customer_name, customer_phone, governorate, address, notes,
            items, shipping_fee, discount, total, payment_method, payment_status, status
     FROM orders
     WHERE created_at >= $1 AND status <> 'cancelled'
     ORDER BY created_at ASC
     LIMIT 200`,
    [windowStart.toISOString()]
  );

  let queuedMissing = 0;
  for (const ord of ordRows) {
    const existingSale = await sql.query(
      `SELECT id FROM sahl_desktop_orders WHERE order_id = $1 AND action_type = 'sale' LIMIT 1`,
      [String(ord.id)]
    ).catch(() => []);
    if (existingSale?.length) continue;
    const rawItems = Array.isArray(ord.items) ? ord.items : [];
    const itemsTotal = round2(rawItems.reduce((s, l) => s + Number(l?.quantity || 0) * Number(l?.product?.price ?? l?.price ?? 0), 0));
    const isPaid = ['paid', 'verified'].includes(String(ord.payment_status || '').toLowerCase());
    const paidAmount = isPaid || cfg?.unpaid_policy === 'paid_to_treasury' ? itemsTotal : 0;
    const enq = await enqueueSplitOrderToSahlDesktop(sql, {
      orderId: String(ord.id),
      orderNumber: String(ord.order_number || ord.id),
      source: 'hourly_reconcile',
      customerName: String(ord.customer_name || ''),
      customerPhone: String(ord.customer_phone || ''),
      customerAddress: [ord.governorate, ord.address].filter(Boolean).join(' - '),
      paymentMethod: ord.payment_method,
      totalAmount: itemsTotal,
      paidAmount,
      remainingAmount: Math.max(0, round2(itemsTotal - paidAmount)),
      notes: `حالة الدفع:${ord.payment_status || 'unpaid'}`,
      items: rawItems,
    }, cfg);
    if (enq.queued) queuedMissing += (Array.isArray(enq.jobs) ? enq.jobs.filter((j) => j.queued).length : 1);
  }

  // Also ensure any cancelled orders from this window that were already synced to Sahl have a cancel_sale job!
  const cancelledRows = await sql.query(
    `SELECT id, order_number, customer_name, customer_phone, items, cancellation_reason
     FROM orders
     WHERE status = 'cancelled' AND updated_at >= $1
     LIMIT 100`,
    [windowStart.toISOString()]
  ).catch(() => []);
  for (const co of cancelledRows) {
    const res = await enqueueCancelToSahlDesktop(sql, {
      orderId: String(co.id),
      orderNumber: String(co.order_number || co.id),
      customerName: String(co.customer_name || ''),
      customerPhone: String(co.customer_phone || ''),
      items: Array.isArray(co.items) ? co.items : [],
      reason: String(co.cancellation_reason || 'إلغاء مؤكد في المراجعة التلقائية'),
      source: 'hourly_reconcile_cancel',
    }).catch(() => ({ action: 'noop' }));
    if (res?.action === 'queued_cancel') queuedMissing++;
  }

  const staleCutoff = new Date(windowEnd.getTime() - 5 * 60_000).toISOString();
  const stuck = await sql.query(
    `UPDATE sahl_desktop_orders
     SET status='pending', agent_id=NULL, claimed_at=NULL, last_error='تمت إعادة الجدولة (عملية متوقفة)', updated_at=NOW()
     WHERE status='claimed' AND claimed_at < $1 AND attempts < 5
     RETURNING order_id`,
    [staleCutoff]
  );

  const failed = await sql.query(
    `UPDATE sahl_desktop_orders
     SET status='pending', agent_id=NULL, claimed_at=NULL, updated_at=NOW()
     WHERE status='failed' AND attempts < 5 AND created_at >= $1
     RETURNING order_id`,
    [windowStart.toISOString()]
  );

  const countsRows = await sql.query(
    `SELECT status, COUNT(*)::int AS cnt FROM sahl_desktop_orders GROUP BY status`
  );
  const cMap = new Map(countsRows.map((r) => [r.status, r.cnt]));
  const alreadySynced = Number(cMap.get('synced') || 0);
  const stillPending = Number(cMap.get('pending') || 0) + Number(cMap.get('claimed') || 0);
  const totalFailed = Number(cMap.get('failed') || 0);
  // Count only active, non-cancelled, non-legacy-admin failed orders so old cancelled/test rows do not spam critical alerts.
  const activeFailedRows = await sql.query(
    `SELECT COUNT(*)::int AS cnt
     FROM sahl_desktop_orders s
     LEFT JOIN orders o ON o.id = s.order_id OR o.order_number = s.order_number
     WHERE s.status = 'failed'
       AND s.order_id NOT LIKE 'ADMIN-%'
       AND COALESCE(o.status, '') NOT IN ('cancelled', 'refunded')`
  ).catch(() => [{ cnt: totalFailed }]);
  const stillFailed = Number(activeFailedRows?.[0]?.cnt ?? totalFailed);
  const legacyOrCancelledFailed = Math.max(0, totalFailed - stillFailed);

  const summary = `فحص ${ordRows.length} طلب | ناقص أُضيف: ${queuedMissing} | معلق أُعيد: ${stuck.length} | فاشل أُعيد: ${failed.length} | مكتمل: ${alreadySynced} | انتظار: ${stillPending} | فاشل نشط: ${stillFailed}${legacyOrCancelledFailed ? ` (ملغي/قديم: ${legacyOrCancelledFailed})` : ''}`;
  const auditId = `sa-${randomUUID().slice(0, 14)}`;
  const inserted = await sql.query(
    `INSERT INTO sahl_desktop_audits (
       id, run_type, window_start, window_end, checked_orders, queued_missing,
       requeued_stuck, requeued_failed, already_synced, still_pending, still_failed, summary, details_json
     ) VALUES ($1,$2,$3,$4,$5,$6,$7,$8,$9,$10,$11,$12,$13::jsonb)
     RETURNING *`,
    [
      auditId, runType, windowStart.toISOString(), windowEnd.toISOString(),
      ordRows.length, queuedMissing, stuck.length, failed.length,
      alreadySynced, stillPending, stillFailed, summary,
      JSON.stringify({
        stuckIds: stuck.map((r) => r.order_id),
        failedIds: failed.map((r) => r.order_id),
        totalFailed,
        legacyOrCancelledFailed,
      }),
    ]
  );

  return { ok: true, audit: inserted[0] };
}

export async function resolveProductForBranchItem(sql, branchId, item) {
  const key = String(item?.itemKey || item?.entityKey || '').trim();
  const rawBarcode = String(item?.barcode || '').trim();
  const boxBarcode = normalizeManufacturerBarcode(rawBarcode);
  const code = String(item?.code || '').trim();
  const candidates = Array.from(new Set([boxBarcode, rawBarcode, code, key].filter(Boolean)));
  if (!candidates.length) return null;

  // 1. Explicit manual branch alias wins first
  const aliasRows = await sql.query(
    `SELECT product_id, manufacturer_barcode FROM sahl_item_aliases
     WHERE (branch_id = $1 AND branch_item_key = $2)
        OR (manufacturer_barcode <> '' AND manufacturer_barcode = ANY($3::text[]))
     LIMIT 1`,
    [String(branchId || 'retail_main'), key, candidates]
  ).catch(() => []);
  const aliasPid = aliasRows?.[0]?.product_id ? String(aliasRows[0].product_id).trim() : '';
  const aliasBoxBc = aliasRows?.[0]?.manufacturer_barcode ? normalizeManufacturerBarcode(aliasRows[0].manufacturer_barcode) : '';

  if (aliasPid) {
    const byAlias = await sql.query(
      `SELECT id, stock_quantity, price, is_active FROM products WHERE id = $1 LIMIT 1`,
      [aliasPid]
    ).catch(() => []);
    if (byAlias?.length) return { product: byAlias[0], matchedBy: 'alias', manufacturerBarcode: aliasBoxBc || boxBarcode };
  }

  // 2. Real manufacturer box barcode (EAN/UPC), then exact product id, then SKU/source_item_code
  const lookupList = Array.from(new Set([aliasBoxBc, boxBarcode, rawBarcode, code, key].filter(Boolean)));
  const matches = await sql.query(
    `SELECT id, stock_quantity, price, is_active FROM products
     WHERE id = $1
        OR specs->>'الباركود الدولي' = ANY($2::text[])
        OR specs->'__product_data'->>'sku' = ANY($2::text[])
        OR specs->'__product_data'->>'source_item_code' = ANY($2::text[])
     LIMIT 1`,
    [key, lookupList]
  );
  if (matches?.length) {
    return { product: matches[0], matchedBy: boxBarcode ? 'manufacturer_barcode' : 'sku_or_id', manufacturerBarcode: aliasBoxBc || boxBarcode };
  }
  return null;
}

export async function recomputeProductStockFromBranches(sql, productId, cfg) {
  const branches = resolveBranches(cfg?.branches);
  const mode = String(cfg?.stock_merge_mode || 'primary_only');
  if (mode === 'manual_review') return { applied: false, reason: 'manual_review' };

  const primaryBranchId = resolvePrimaryOnlineBranchId(cfg);
  const enabledStockBranches = mode === 'sum_enabled'
    ? branches.filter((b) => b.merge_stock_to_store).map((b) => b.id)
    : [primaryBranchId];
  if (!enabledStockBranches.length) return { applied: false, reason: 'no_enabled_branches' };

  for (const bId of enabledStockBranches) {
    if (await isPooledBranchItem(sql, bId, [], String(productId))) {
      return { applied: false, reason: 'pooled_sku' };
    }
  }

  const rows = await sql.query(
    `SELECT branch_id, stock_qty FROM sahl_branch_items
     WHERE product_id = $1 AND branch_id = ANY($2::text[])`,
    [String(productId), enabledStockBranches]
  ).catch(() => []);
  if (!Array.isArray(rows) || !rows.length) return { applied: false, reason: 'no_branch_rows' };

  let totalQty = rows.reduce((sum, r) => sum + Number(r.stock_qty || 0), 0);
  // Keep in-transit inter-branch stock ("حساب الشيخ") visible when summing both branches
  if (mode === 'sum_enabled') {
    const transit = await sql.query(
      `SELECT COALESCE(SUM(qty), 0)::float8 AS q FROM sahl_branch_transfers
       WHERE product_id = $1 AND status = 'in_transit'
         AND from_branch_id = ANY($2::text[]) AND to_branch_id = ANY($2::text[])`,
      [String(productId), enabledStockBranches]
    ).catch(() => []);
    totalQty += Number(transit?.[0]?.q || 0);
  }

  const revCfg = cfg?.reverse_sync || {};
  const buffer = Math.max(0, Number(revCfg?.safety_buffer || 0));
  const nextQty = Math.max(0, Math.floor(totalQty) - buffer);
  const shouldHideWhenZero = revCfg?.out_of_stock_mode === 'whatsapp_inquiry'
    ? false
    : Boolean(revCfg?.hide_when_zero);
  const sets = ['stock_quantity = $1', 'updated_at = NOW()'];
  const params = [nextQty];
  if (shouldHideWhenZero) {
    params.push(nextQty > 0);
    sets.push(`is_active = $${params.length}`);
  } else if (revCfg?.out_of_stock_mode === 'whatsapp_inquiry') {
    params.push(true);
    sets.push(`is_active = $${params.length}`);
  }
  params.push(String(productId));
  await sql.query(`UPDATE products SET ${sets.join(', ')} WHERE id = $${params.length}`, params);
  return { applied: true, nextQty, mode, branchesUsed: rows.map((r) => r.branch_id) };
}

export async function applySingleReverseEventToStore(sql, eventRow, revCfg, globalCfg = null) {
  const payload = eventRow?.payload_json && typeof eventRow.payload_json === 'object' ? eventRow.payload_json : {};
  const entityType = String(eventRow?.entity_type || '');
  if (!['item_stock', 'item_price'].includes(entityType)) {
    return { applied: false, note: 'الحدث معلوماتي فقط (فواتير / حسابات / خزينة)' };
  }
  const branchId = String(eventRow?.branch_id || 'retail_main').trim() || 'retail_main';
  const barcode = String(payload.barcode || '').trim();
  const code = String(payload.code || '').trim();
  const key = String(eventRow.entity_key || '').trim();

  const resolved = await resolveProductForBranchItem(sql, branchId, { itemKey: key, barcode, code });
  if (!resolved?.product) {
    return { applied: false, note: `لم يتم العثور على منتج مطابق في Joe Store (${branchId}: ${key})` };
  }
  const prod = resolved.product;
  // Never let a pooled SKU (e.g. one generic case/screen item in Sahl covering many phone models)
  // overwrite a single model's stock or price via LIMIT 1.
  if (await isPooledBranchItem(sql, branchId, [key, barcode, code], prod.id)) {
    const note = `صنف مجمّع (${branchId}: ${key}) مرتبط بأكثر من موديل — تم تخطي التحديث العكسي لمنع تضارب الكميات`;
    await sql.query(
      `UPDATE sahl_desktop_events SET apply_note = $2 WHERE event_id = $1`,
      [eventRow.event_id, note]
    ).catch(() => {});
    return { applied: false, pooled: true, note };
  }
  // Guard against race condition: if there is ANY pending/claimed sale/cancel/return/purchase
  // job in sahl_desktop_orders for this SKU, defer overwriting stock until the agent finishes!
  if (payload.stockQuantity != null && Number.isFinite(Number(payload.stockQuantity))) {
    const skuCandidates = Array.from(new Set([prod.id, barcode, code, key].filter(Boolean)));
    const pendingMatch = await sql.query(
      `SELECT id, order_number, action_type FROM sahl_desktop_orders
       WHERE status IN ('pending', 'claimed')
         AND EXISTS (
           SELECT 1 FROM jsonb_array_elements(items_json) it
           WHERE (it->>'productId') = ANY($1::text[])
              OR (it->>'barcode') = ANY($1::text[])
              OR (it->>'code') = ANY($1::text[])
         )
       LIMIT 1`,
      [skuCandidates]
    ).catch(() => []);
    if (Array.isArray(pendingMatch) && pendingMatch.length > 0) {
      const note = `مؤجّل: يوجد ${pendingMatch[0].action_type} معلق للطلب ${pendingMatch[0].order_number} لم يُنفَّذ بعد في سهل`;
      await sql.query(
        `UPDATE sahl_desktop_events SET apply_note = $2 WHERE event_id = $1`,
        [eventRow.event_id, note]
      );
      return { applied: false, deferred: true, note };
    }
  }

  const branchList = globalCfg ? resolveBranches(globalCfg.branches) : [];
  const branchCfg = branchList.find((b) => b.id === branchId) || null;
  const allowStockMerge = branchCfg ? branchCfg.merge_stock_to_store !== false : true;
  const allowPriceMerge = branchCfg ? Boolean(branchCfg.merge_price_to_store && revCfg?.auto_apply_price_to_store) : Boolean(revCfg?.auto_apply_price_to_store);

  const sets = ['updated_at = NOW()'];
  const params = [];
  const notes = [];

  if (payload.stockQuantity != null && Number.isFinite(Number(payload.stockQuantity)) && allowStockMerge) {
    if (globalCfg && globalCfg.stock_merge_mode === 'sum_enabled') {
      const merged = await recomputeProductStockFromBranches(sql, prod.id, globalCfg);
      if (merged.applied) {
        notes.push(`مخزون مدمج→${merged.nextQty}`);
      }
    } else {
      const buffer = Math.max(0, Number(revCfg?.safety_buffer || 0));
      const nextQty = Math.max(0, Math.floor(Number(payload.stockQuantity)) - buffer);
      const shouldHideWhenZero = revCfg?.out_of_stock_mode === 'whatsapp_inquiry'
        ? false
        : Boolean(revCfg?.hide_when_zero);
      params.push(nextQty);
      sets.push(`stock_quantity = $${params.length}`);
      if (shouldHideWhenZero) {
        params.push(nextQty > 0);
        sets.push(`is_active = $${params.length}`);
      } else if (revCfg?.out_of_stock_mode === 'whatsapp_inquiry') {
        params.push(true);
        sets.push(`is_active = $${params.length}`);
      }
      notes.push(`مخزون→${nextQty}`);
    }
  }
  if (payload.price != null && Number(payload.price) > 0 && allowPriceMerge) {
    const nextPrice = round2(Number(payload.price));
    params.push(nextPrice);
    sets.push(`price = $${params.length}`);
    notes.push(`سعر→${nextPrice}`);
  }

  if (params.length === 0 && notes.length === 0) {
    return { applied: false, note: 'لا توجد حقول مفعّلة للتطبيق التلقائي لهذا الفرع' };
  }

  if (params.length > 0) {
    params.push(prod.id);
    await sql.query(`UPDATE products SET ${sets.join(', ')} WHERE id = $${params.length}`, params);
  }
  const note = `تم التحديث في المتجر (${prod.id} | ${branchId}): ${notes.join(' | ')}`;
  await sql.query(
    `UPDATE sahl_desktop_events SET applied_to_store = TRUE, apply_note = $2, applied_at = NOW() WHERE event_id = $1`,
    [eventRow.event_id, note]
  );
  return { applied: true, note };
}

export async function autoSettleInTransitTransfers(sql, toBranchId, productId, positiveDelta) {
  let remaining = Number(positiveDelta || 0);
  if (!productId || !Number.isFinite(remaining) || remaining <= 0) return { settled: 0, settledQty: 0 };

  const rows = await sql.query(
    `SELECT id, qty, note FROM sahl_branch_transfers
     WHERE status = 'in_transit' AND to_branch_id = $1 AND product_id = $2
     ORDER BY created_at ASC
     LIMIT 20`,
    [String(toBranchId || 'retail_main'), String(productId)]
  ).catch(() => []);
  if (!Array.isArray(rows) || !rows.length) return { settled: 0, settledQty: 0 };

  let settled = 0;
  let settledQty = 0;
  for (const row of rows) {
    const trQty = Number(row.qty || 0);
    if (trQty <= 0 || trQty > remaining + 1e-6) continue;
    const extraNote = ' — تم إغلاق التحويل تلقائياً عند رصد زيادة المخزون في الفرع المستلم (منع مضاعفة الكمية)';
    const nextNote = String(row.note || '').includes('تم إغلاق التحويل تلقائياً')
      ? String(row.note || '')
      : `${String(row.note || '')}${extraNote}`.slice(0, 400);
    await sql.query(
      `UPDATE sahl_branch_transfers
       SET status = 'received', received_at = NOW(), note = $2
       WHERE id = $1 AND status = 'in_transit'`,
      [row.id, nextNote]
    ).catch(() => {});
    remaining -= trQty;
    settled++;
    settledQty += trQty;
  }
  return { settled, settledQty };
}

export async function replayDeferredReverseEventsForJob(sql, job, cfg) {
  const items = Array.isArray(job?.items_json) ? job.items_json : (Array.isArray(job?.items) ? job.items : []);
  const skuSet = new Set();
  for (const it of items) {
    for (const v of [it?.productId, it?.barcode, it?.code, ...(Array.isArray(it?.barcodes) ? it.barcodes : [])]) {
      const s = String(v || '').trim();
      if (s) skuSet.add(s);
    }
  }
  const skuCandidates = Array.from(skuSet);
  if (!skuCandidates.length) return { replayed: 0, applied: 0 };

  const deferred = await sql.query(
    `SELECT * FROM sahl_desktop_events
     WHERE applied_to_store = FALSE
       AND origin <> 'agent'
       AND entity_type IN ('item_stock', 'item_price')
       AND apply_note LIKE 'مؤجّل:%'
       AND (
         entity_key = ANY($1::text[])
         OR (payload_json->>'barcode') = ANY($1::text[])
         OR (payload_json->>'code') = ANY($1::text[])
       )
     ORDER BY created_at ASC
     LIMIT 30`,
    [skuCandidates]
  ).catch(() => []);
  if (!Array.isArray(deferred) || !deferred.length) return { replayed: 0, applied: 0 };

  let applied = 0;
  for (const ev of deferred) {
    const res = await applySingleReverseEventToStore(sql, ev, cfg?.reverse_sync || {}, cfg).catch(() => ({ applied: false }));
    if (res?.applied) applied++;
  }
  return { replayed: deferred.length, applied };
}

export async function syncOrderActionToBranchStockAndReplay(sql, job, status, sahlInvoiceNumber, cfg) {
  if (!job) return { branchUpdated: 0, replayed: 0, applied: 0, transfersSettled: 0 };
  const branchId = String(job.branch_id || job.branchId || 'retail_main').trim() || 'retail_main';
  const actionType = String(job.action_type || job.actionType || 'sale').trim();
  const source = String(job.source || '').trim();
  const orderId = String(job.order_id || job.orderId || '').trim();
  const items = Array.isArray(job.items_json) ? job.items_json : (Array.isArray(job.items) ? job.items : []);
  const revCfg = cfg?.reverse_sync || {};
  let branchUpdated = 0;
  let transfersSettled = 0;

  if (status === 'synced') {
    if (source === 'inter_branch_transfer' && actionType === 'purchase' && orderId) {
      await sql.query(
        `UPDATE sahl_branch_transfers
         SET status = 'received', dest_invoice_no = $2, received_at = NOW()
         WHERE id = $1 AND status = 'in_transit'`,
        [orderId, String(sahlInvoiceNumber || '')]
      ).catch(() => {});
      transfersSettled++;
    } else if (source === 'inter_branch_transfer_out' && actionType === 'sale' && orderId.endsWith(':out')) {
      const trId = orderId.slice(0, -4);
      await sql.query(
        `UPDATE sahl_branch_transfers
         SET source_invoice_no = $2
         WHERE id = $1`,
        [trId, String(sahlInvoiceNumber || '')]
      ).catch(() => {});
    }

    const touchedProductIds = new Set();
    for (const it of items) {
      const qty = Number(it?.quantity ?? 0);
      if (!Number.isFinite(qty) || qty < 0) continue;
      if (actionType !== 'stocktake' && qty <= 0) continue;

      const resolved = await resolveProductForBranchItem(sql, branchId, {
        itemKey: String(it?.barcode || it?.code || it?.productId || ''),
        barcode: String(it?.barcode || ''),
        code: String(it?.code || ''),
      }).catch(() => null);
      const pid = resolved?.product?.id || String(it?.productId || '').trim() || null;
      const candKeys = Array.from(new Set([
        String(it?.barcode || '').trim(),
        String(it?.code || '').trim(),
        String(it?.productId || '').trim(),
        ...(Array.isArray(it?.barcodes) ? it.barcodes.map((x) => String(x || '').trim()) : []),
      ].filter(Boolean)));
      if (!pid && !candKeys.length) continue;

      const existingRows = await sql.query(
        `SELECT item_key, stock_qty, product_id FROM sahl_branch_items
         WHERE branch_id = $1 AND (
           ($2::text IS NOT NULL AND product_id = $2::text)
           OR item_key = ANY($3::text[])
           OR (manufacturer_barcode <> '' AND manufacturer_barcode = ANY($3::text[]))
           OR (internal_code <> '' AND internal_code = ANY($3::text[]))
         )
         LIMIT 1`,
        [branchId, pid, candKeys]
      ).catch(() => []);

      if (existingRows?.length) {
        const row = existingRows[0];
        const prevQty = Number(row.stock_qty || 0);
        let nextQty = prevQty;
        if (actionType === 'stocktake') nextQty = qty;
        else if (actionType === 'sale' || actionType === 'purchase_return') nextQty = Math.max(0, prevQty - qty);
        else if (actionType === 'cancel_sale' || actionType === 'sales_return' || actionType === 'purchase') nextQty = prevQty + qty;
        else continue;

        await sql.query(
          `UPDATE sahl_branch_items SET stock_qty = $3, updated_at = NOW()
           WHERE branch_id = $1 AND item_key = $2`,
          [branchId, row.item_key, nextQty]
        ).catch(() => {});
        branchUpdated++;

        const matchedPid = row.product_id || pid;
        if (matchedPid) {
          touchedProductIds.add(matchedPid);
          if (source !== 'inter_branch_transfer' && nextQty > prevQty && (actionType === 'purchase' || actionType === 'stocktake')) {
            const stRes = await autoSettleInTransitTransfers(sql, branchId, matchedPid, nextQty - prevQty);
            transfersSettled += stRes.settled;
          }
        }
      }
    }

    if (cfg?.stock_merge_mode === 'sum_enabled' && revCfg.conflict_policy !== 'manual_review') {
      for (const pid of touchedProductIds) {
        const pendingMatch = await sql.query(
          `SELECT id FROM sahl_desktop_orders
           WHERE status IN ('pending', 'claimed')
             AND EXISTS (
               SELECT 1 FROM jsonb_array_elements(items_json) it
               WHERE (it->>'productId') = $1
             )
           LIMIT 1`,
          [pid]
        ).catch(() => []);
        if (!pendingMatch?.length) {
          await recomputeProductStockFromBranches(sql, pid, cfg).catch(() => {});
        }
      }
    }
  }

  const replay = await replayDeferredReverseEventsForJob(sql, job, cfg);
  return { branchUpdated, transfersSettled, replayed: replay.replayed, applied: replay.applied };
}

export async function ingestSahlDesktopEvents(sql, events, cfg, explicitBranchId = null) {
  await ensureSahlDesktopTables(sql);
  const revCfg = cfg?.reverse_sync || {};
  const branchId = String(explicitBranchId || resolvePrimaryOnlineBranchId(cfg)).trim() || 'retail_main';
  const branches = resolveBranches(cfg?.branches);
  const branchCfg = branches.find((b) => b.id === branchId) || branches[0];
  let inserted = 0;
  let applied = 0;
  let suppressed = 0;
  let transfersDetected = 0;
  let transfersSettled = 0;
  let customerConflicts = 0;

  for (const ev of (Array.isArray(events) ? events : []).slice(0, 120)) {
    const eventId = String(ev?.eventId || `rev-${randomUUID().slice(0, 12)}`);
    const entityType = String(ev?.entityType || 'unknown');
    const entityKey = String(ev?.entityKey || '');
    let eventKind = String(ev?.eventKind || 'updated');
    const origin = String(ev?.origin || 'sahl_desktop');
    const payload = ev?.payload && typeof ev.payload === 'object' ? ev.payload : {};

    let presetNote = origin === 'agent' ? 'تم تجاهل الصدى (عملية نفذها البوت نفسه)' : '';

    // Tag internal inter-branch transfers ("حساب الشيخ" / "صاحب المحل") so they NEVER double-count as retail sales!
    if (entityType === 'sales_invoice' && isInternalTransferAccount(payload.accountName, branchCfg, cfg?.internal_transfer_accounts)) {
      eventKind = eventKind === 'deleted' ? 'internal_transfer_deleted' : 'internal_transfer';
      presetNote = `تحويل داخلي بين الفروع (${payload.accountName || 'حساب الشيخ'}) — لا يُحسب كمبيعات قطاعي`;
    }

    const rows = await sql.query(
      `INSERT INTO sahl_desktop_events (event_id, branch_id, entity_type, entity_key, event_kind, origin, payload_json, apply_note)
       VALUES ($1,$2,$3,$4,$5,$6,$7::jsonb,$8)
       ON CONFLICT (event_id) DO NOTHING
       RETURNING *`,
      [eventId, branchId, entityType, entityKey, eventKind, origin, JSON.stringify(payload), presetNote]
    );
    if (!rows.length) continue;
    inserted++;

    // Record branch-native inventory snapshot even if branch doesn't auto-merge into Joe Store
    if (entityType === 'item_stock' || entityType === 'item_price') {
      const resolved = await resolveProductForBranchItem(sql, branchId, {
        itemKey: entityKey,
        barcode: payload.barcode,
        code: payload.code,
      }).catch(() => null);
      const boxBc = resolved?.manufacturerBarcode || normalizeManufacturerBarcode(payload.barcode);
      const nextStock = Number.isFinite(Number(payload.stockQuantity)) ? Number(payload.stockQuantity) : 0;

      // Capture previous branch quantity before upserting so we can detect positive arrivals
      // and auto-close matching in_transit transfers (preventing double counting!)
      const prevRows = await sql.query(
        `SELECT stock_qty FROM sahl_branch_items WHERE branch_id = $1 AND item_key = $2 LIMIT 1`,
        [branchId, entityKey]
      ).catch(() => []);
      const prevStock = prevRows?.length
        ? Number(prevRows[0].stock_qty || 0)
        : (payload._previous && Number.isFinite(Number(payload._previous.stockQuantity))
          ? Number(payload._previous.stockQuantity)
          : nextStock);

      await sql.query(
        `INSERT INTO sahl_branch_items (
           branch_id, item_key, manufacturer_barcode, internal_code, item_name,
           product_id, stock_qty, retail_price, avg_cost, last_purchase_cost, updated_at
         ) VALUES ($1,$2,$3,$4,$5,$6,$7,$8,$9,$10,NOW())
         ON CONFLICT (branch_id, item_key) DO UPDATE SET
           manufacturer_barcode = CASE WHEN EXCLUDED.manufacturer_barcode <> '' THEN EXCLUDED.manufacturer_barcode ELSE sahl_branch_items.manufacturer_barcode END,
           internal_code = EXCLUDED.internal_code,
           item_name = EXCLUDED.item_name,
           product_id = COALESCE(EXCLUDED.product_id, sahl_branch_items.product_id),
           stock_qty = EXCLUDED.stock_qty,
           retail_price = COALESCE(EXCLUDED.retail_price, sahl_branch_items.retail_price),
           avg_cost = COALESCE(EXCLUDED.avg_cost, sahl_branch_items.avg_cost),
           last_purchase_cost = COALESCE(EXCLUDED.last_purchase_cost, sahl_branch_items.last_purchase_cost),
           updated_at = NOW()`,
        [
          branchId,
          entityKey,
          boxBc,
          String(payload.code || ''),
          String(payload.name || ''),
          resolved?.product?.id || null,
          nextStock,
          Number.isFinite(Number(payload.price)) ? Number(payload.price) : null,
          Number.isFinite(Number(payload.avgCost)) ? Number(payload.avgCost) : null,
          Number.isFinite(Number(payload.lastPurchaseCost)) ? Number(payload.lastPurchaseCost) : null,
        ]
      ).catch(() => {});

      const positiveDelta = nextStock - prevStock;
      if (entityType === 'item_stock' && origin !== 'agent' && positiveDelta > 0 && resolved?.product?.id) {
        const settleRes = await autoSettleInTransitTransfers(sql, branchId, resolved.product.id, positiveDelta);
        transfersSettled += settleRes.settled;
      }
    }

    // Track inter-branch transfer ledger ("حساب الشيخ") when wholesale sells to internal account
    if (eventKind === 'internal_transfer_deleted' && payload.invoiceNumber) {
      const deletedRows = await sql.query(
        `UPDATE sahl_branch_transfers
         SET status = 'cancelled', note = 'تم حذف فاتورة التحويل من سهل'
         WHERE from_branch_id = $1 AND source_invoice_no = $2 AND status = 'in_transit'
         RETURNING product_id`,
        [branchId, String(payload.invoiceNumber)]
      ).catch(() => []);
      if (cfg?.stock_merge_mode === 'sum_enabled') {
        for (const r of Array.isArray(deletedRows) ? deletedRows : []) {
          if (r?.product_id) await recomputeProductStockFromBranches(sql, r.product_id, cfg).catch(() => {});
        }
      }
      continue;
    }
    if (eventKind === 'internal_transfer' && payload.invoiceNumber) {
      const targetBranch = branches.find((b) => b.id !== branchId)?.id || 'retail_main';
      const existingTr = await sql.query(
        `SELECT id, product_id FROM sahl_branch_transfers WHERE from_branch_id = $1 AND source_invoice_no = $2`,
        [branchId, String(payload.invoiceNumber)]
      ).catch(() => []);
      const lines = Array.isArray(payload.lines) ? payload.lines.filter((ln) => ln && Number(ln.qty || 0) > 0) : [];
      if (lines.length > 0) {
        const hasLinkedRows = Array.isArray(existingTr) && existingTr.some((r) => Boolean(r.product_id));
        if (!hasLinkedRows) {
          // If an earlier header-only placeholder existed for this invoice, replace it with real SKU lines
          if (Array.isArray(existingTr) && existingTr.length === 1 && !existingTr[0].product_id) {
            await sql.query(`DELETE FROM sahl_branch_transfers WHERE id = $1`, [existingTr[0].id]).catch(() => {});
          }
          const touchedPids = new Set();
          for (const ln of lines) {
            const trResolved = await resolveProductForBranchItem(sql, branchId, {
              itemKey: String(ln.barcode || ln.code || ln.itemNumber || ''),
              barcode: ln.barcode,
              code: ln.code,
            }).catch(() => null);
            const trPid = trResolved?.product?.id || null;
            const trBoxBc = trResolved?.manufacturerBarcode || normalizeManufacturerBarcode(ln.barcode);
            const trNote = trPid
              ? 'مقروءة تلقائياً من تفاصيل فاتورة التحويل ومربوطة بالمنتج — ستُغلق تلقائياً عند رصد الزيادة في الفرع المستلم'
              : 'مقروءة من تفاصيل فاتورة التحويل — اربط الباركود بالمتجر لتُحسب ضمن in_transit';
            await sql.query(
              `INSERT INTO sahl_branch_transfers (
                 id, from_branch_id, to_branch_id, account_name, source_invoice_no,
                 manufacturer_barcode, product_id, item_name, qty, unit_amount, status, note
               ) VALUES ($1,$2,$3,$4,$5,$6,$7,$8,$9,$10,'in_transit',$11)`,
              [
                `sbt-${randomUUID().slice(0, 14)}`,
                branchId,
                targetBranch,
                String(payload.accountName || 'حساب الشيخ'),
                String(payload.invoiceNumber || ''),
                trBoxBc,
                trPid,
                String(ln.name || ln.barcode || ln.code || `صنف من فاتورة #${payload.invoiceNumber}`),
                Math.max(0, Number(ln.qty || 0)),
                Math.max(0, Number(ln.unitPrice || ln.lineTotal || 0)),
                trNote,
              ]
            ).catch(() => {});
            transfersDetected++;
            if (trPid) touchedPids.add(trPid);
          }
          if (cfg?.stock_merge_mode === 'sum_enabled' && revCfg.conflict_policy !== 'manual_review') {
            for (const pid of touchedPids) {
              await recomputeProductStockFromBranches(sql, pid, cfg).catch(() => {});
            }
          }
        }
      } else if (!existingTr?.length) {
        const trResolved = (payload.barcode || payload.code)
          ? await resolveProductForBranchItem(sql, branchId, {
            itemKey: String(payload.barcode || payload.code || ''),
            barcode: payload.barcode,
            code: payload.code,
          }).catch(() => null)
          : null;
        const trNote = trResolved?.product?.id
          ? 'مرصودة تلقائياً من حساب داخلي ومربوطة بالمنتج — ستُغلق تلقائياً عند رصد الزيادة في الفرع المستلم'
          : 'مرصودة تلقائياً من حساب داخلي (رأس فاتورة بدون باركود صنف) — لا تُجمع كـ in_transit حتى تربطها بصنف لمنع التضارب';
        await sql.query(
          `INSERT INTO sahl_branch_transfers (
             id, from_branch_id, to_branch_id, account_name, source_invoice_no,
             manufacturer_barcode, product_id, item_name, qty, unit_amount, status, note
           ) VALUES ($1,$2,$3,$4,$5,$6,$7,$8,$9,$10,'in_transit',$11)`,
          [
            `sbt-${randomUUID().slice(0, 14)}`,
            branchId,
            targetBranch,
            String(payload.accountName || 'حساب الشيخ'),
            String(payload.invoiceNumber || ''),
            trResolved?.manufacturerBarcode || normalizeManufacturerBarcode(payload.barcode),
            trResolved?.product?.id || null,
            String(payload.itemName || `فاتورة تحويل #${payload.invoiceNumber}`),
            Math.max(0, Number(payload.qty || 0)),
            Math.max(0, Number(payload.total || 0)),
            trNote,
          ]
        ).catch(() => {});
        transfersDetected++;
      }
      continue;
    }

    // Branch-aware customer deduplication (flags fuzzy Arabic name / phone conflicts for review!)
    if (entityType === 'account_balance' && branchCfg?.merge_customers !== false) {
      const normName = normalizeArabicName(payload.name || '');
      const normPhone = normalizeEgyptianPhone(payload.phone || '');
      const existing = await sql.query(
        `SELECT canonical_customer_id, branch_id, sahl_account_key, sahl_account_name, normalized_name, normalized_phone, match_status, conflict_reason
         FROM sahl_customer_aliases
         LIMIT 500`
      ).catch(() => []);
      const match = matchCustomerIdentity(
        { branch_id: branchId, account_key: entityKey, name: payload.name, phone: payload.phone },
        existing
      );
      if (match.match_status === 'review_needed') customerConflicts++;
      await sql.query(
        `INSERT INTO sahl_customer_aliases (
           id, canonical_customer_id, branch_id, sahl_account_key, sahl_account_name,
           normalized_name, normalized_phone, match_status, conflict_reason, updated_at
         ) VALUES ($1,$2,$3,$4,$5,$6,$7,$8,$9,NOW())
         ON CONFLICT (branch_id, sahl_account_key) DO UPDATE SET
           sahl_account_name = EXCLUDED.sahl_account_name,
           normalized_name = EXCLUDED.normalized_name,
           normalized_phone = EXCLUDED.normalized_phone,
           conflict_reason = CASE WHEN sahl_customer_aliases.match_status IN ('merged','separate') THEN sahl_customer_aliases.conflict_reason ELSE EXCLUDED.conflict_reason END,
           updated_at = NOW()`,
        [
          `sca-${randomUUID().slice(0, 12)}`,
          match.canonical_customer_id,
          branchId,
          entityKey,
          String(payload.name || ''),
          normName,
          normPhone,
          match.match_status,
          match.conflict_reason,
        ]
      ).catch(() => {});
    }

    if (origin === 'agent') {
      suppressed++;
      continue;
    }

    const shouldAutoApply =
      (entityType === 'item_stock' && revCfg.auto_apply_stock_to_store && branchCfg?.merge_stock_to_store !== false) ||
      (entityType === 'item_price' && revCfg.auto_apply_price_to_store && Boolean(branchCfg?.merge_price_to_store));

    if (shouldAutoApply && revCfg.conflict_policy !== 'manual_review') {
      const res = await applySingleReverseEventToStore(sql, rows[0], revCfg, cfg);
      if (res.applied) applied++;
    }
  }

  return { ok: true, branchId, inserted, applied, suppressed, transfersDetected, transfersSettled, customerConflicts };
}

export async function saveSahlItemAlias(sql, input, cfg) {
  await ensureSahlDesktopTables(sql);
  const branchId = String(input?.branchId || 'retail_main').trim() || 'retail_main';
  const branchItemKey = String(input?.branchItemKey || '').trim();
  const productId = String(input?.productId || '').trim();
  const manufacturerBarcode = normalizeManufacturerBarcode(input?.manufacturerBarcode || '');
  const isPooledSku = Boolean(input?.isPooledSku);
  if (!branchItemKey) throw new Error('مفتاح الصنف في الفرع مطلوب.');

  if (!isPooledSku) {
    // Keep strict 1-to-1 replacement unless explicitly marked as a pooled shared SKU
    await sql.query(
      `DELETE FROM sahl_item_aliases WHERE branch_id = $1 AND branch_item_key = $2 AND product_id <> $3`,
      [branchId, branchItemKey, productId]
    ).catch(() => {});
  }
  const id = `sia-${randomUUID().slice(0, 14)}`;
  await sql.query(
    `INSERT INTO sahl_item_aliases (id, branch_id, branch_item_key, product_id, manufacturer_barcode, is_pooled_sku, note, updated_at)
     VALUES ($1,$2,$3,$4,$5,$6,$7,NOW())
     ON CONFLICT (branch_id, branch_item_key, product_id) DO UPDATE SET
       manufacturer_barcode = EXCLUDED.manufacturer_barcode,
       is_pooled_sku = EXCLUDED.is_pooled_sku,
       note = EXCLUDED.note,
       updated_at = NOW()`,
    [id, branchId, branchItemKey, productId, manufacturerBarcode, isPooledSku, String(input?.note || '').slice(0, 300)]
  );
  if (productId) {
    await sql.query(
      `UPDATE sahl_branch_items SET product_id = $3, manufacturer_barcode = CASE WHEN $4 <> '' THEN $4 ELSE manufacturer_barcode END, updated_at = NOW()
       WHERE branch_id = $1 AND item_key = $2`,
      [branchId, branchItemKey, productId, manufacturerBarcode]
    ).catch(() => {});
    if (!isPooledSku && cfg?.stock_merge_mode === 'sum_enabled') {
      await recomputeProductStockFromBranches(sql, productId, cfg).catch(() => {});
    }
  }
  return { success: true, branchId, branchItemKey, productId, manufacturerBarcode, isPooledSku };
}

export async function resolveSahlCustomerAlias(sql, input) {
  await ensureSahlDesktopTables(sql);
  const aliasId = String(input?.id || '').trim();
  const decision = input?.decision === 'separate' ? 'separate' : 'merged';
  const canonicalId = decision === 'separate' ? `cust-${randomUUID().slice(0, 12)}` : String(input?.canonicalCustomerId || '').trim();
  if (!aliasId) throw new Error('معرّف الحساب مطلوب.');
  await sql.query(
    `UPDATE sahl_customer_aliases
     SET match_status = $2,
         canonical_customer_id = CASE WHEN $3 <> '' THEN $3 ELSE canonical_customer_id END,
         conflict_reason = CASE WHEN $2 = 'merged' THEN 'تم تأكيد الدمج يدوياً' ELSE 'تم تأكيد أنهما حسابان منفصلان' END,
         updated_at = NOW()
     WHERE id = $1`,
    [aliasId, decision, canonicalId]
  );
  return { success: true, id: aliasId, decision };
}

export async function createSahlBranchTransfer(sql, input) {
  await ensureSahlDesktopTables(sql);
  const fromBranchId = String(input?.fromBranchId || 'wholesale').trim();
  const toBranchId = String(input?.toBranchId || 'retail_main').trim();
  const accountName = String(input?.accountName || 'حساب الشيخ').trim();
  const qty = Math.max(0.001, Number(input?.qty || 1));
  const unitAmount = Math.max(0, Number(input?.unitAmount || 0));
  const id = `sbt-${randomUUID().slice(0, 14)}`;
  const rows = await sql.query(
    `INSERT INTO sahl_branch_transfers (
       id, from_branch_id, to_branch_id, account_name, source_invoice_no,
       manufacturer_barcode, product_id, item_name, qty, unit_amount, status, note
     ) VALUES ($1,$2,$3,$4,$5,$6,$7,$8,$9,$10,'in_transit',$11)
     RETURNING *`,
    [
      id,
      fromBranchId,
      toBranchId,
      accountName,
      String(input?.sourceInvoiceNo || ''),
      normalizeManufacturerBarcode(input?.manufacturerBarcode || ''),
      input?.productId ? String(input.productId).trim() : null,
      String(input?.itemName || ''),
      qty,
      unitAmount,
      String(input?.note || 'تحويل بضاعة بين الفروع على حساب الشيخ').slice(0, 400),
    ]
  );
  let deductJob = null;
  if (input?.queueDeductInSource && (input?.manufacturerBarcode || input?.productId)) {
    deductJob = await enqueueOrderToSahlDesktop(sql, {
      orderId: `${id}:out`,
      orderNumber: `TRFO-${id.slice(-6).toUpperCase()}`,
      actionType: 'sale',
      branchId: fromBranchId,
      source: 'inter_branch_transfer_out',
      customerName: accountName,
      paymentMethod: 'credit',
      totalAmount: round2(qty * unitAmount),
      paidAmount: 0,
      remainingAmount: round2(qty * unitAmount),
      notes: `صرف تحويل داخلي إلى ${toBranchId} عبر ${accountName}`,
      items: [{
        barcode: String(input.manufacturerBarcode || input.productId),
        productId: String(input.productId || ''),
        name: String(input.itemName || ''),
        quantity: qty,
        unitPrice: unitAmount,
      }],
    });
  }
  let purchaseJob = null;
  if (input?.queuePurchaseInDest && (input?.manufacturerBarcode || input?.productId)) {
    purchaseJob = await enqueueOrderToSahlDesktop(sql, {
      orderId: id,
      orderNumber: `TRF-${id.slice(-6).toUpperCase()}`,
      actionType: 'purchase',
      branchId: toBranchId,
      source: 'inter_branch_transfer',
      customerName: accountName,
      paymentMethod: 'credit',
      totalAmount: round2(qty * unitAmount),
      paidAmount: 0,
      remainingAmount: round2(qty * unitAmount),
      notes: `تحويل داخلي من ${fromBranchId} عبر ${accountName} | فاتورة مصدر: ${input?.sourceInvoiceNo || '-'}`,
      items: [{
        barcode: String(input.manufacturerBarcode || input.productId),
        productId: String(input.productId || ''),
        name: String(input.itemName || ''),
        quantity: qty,
        unitPrice: unitAmount,
      }],
    });
  }
  return { success: true, transfer: rows[0], deductJob, purchaseJob };
}

export async function confirmSahlBranchTransfer(sql, input, cfg) {
  await ensureSahlDesktopTables(sql);
  const transferId = String(input?.id || '').trim();
  const destInvoiceNo = String(input?.destInvoiceNo || '').trim();
  if (!transferId) throw new Error('معرّف التحويل مطلوب.');
  const rows = await sql.query(
    `UPDATE sahl_branch_transfers
     SET status = 'received', dest_invoice_no = $2, received_at = NOW()
     WHERE id = $1
     RETURNING *`,
    [transferId, destInvoiceNo]
  );
  if (rows?.[0]?.product_id && cfg?.stock_merge_mode === 'sum_enabled') {
    await recomputeProductStockFromBranches(sql, rows[0].product_id, cfg).catch(() => {});
  }
  return { success: true, transfer: rows?.[0] || null };
}

export async function getSahlSyncDashboardData(sql, cfg) {
  await ensureSahlDesktopTables(sql);
  const [countsRows, orders, events, audits, commands, branchItems, itemAliases, customerAliases, transfers] = await Promise.all([
    sql.query(`SELECT status, COUNT(*)::int AS cnt FROM sahl_desktop_orders GROUP BY status`),
    sql.query(`SELECT * FROM sahl_desktop_orders ORDER BY created_at DESC LIMIT 60`),
    sql.query(`SELECT * FROM sahl_desktop_events ORDER BY created_at DESC LIMIT 60`),
    sql.query(`SELECT * FROM sahl_desktop_audits ORDER BY created_at DESC LIMIT 20`),
    sql.query(`SELECT * FROM sahl_desktop_commands ORDER BY created_at DESC LIMIT 15`),
    sql.query(`SELECT * FROM sahl_branch_items ORDER BY updated_at DESC LIMIT 120`).catch(() => []),
    sql.query(`SELECT * FROM sahl_item_aliases ORDER BY updated_at DESC LIMIT 120`).catch(() => []),
    sql.query(`SELECT * FROM sahl_customer_aliases ORDER BY (CASE WHEN match_status='review_needed' THEN 0 ELSE 1 END), updated_at DESC LIMIT 120`).catch(() => []),
    sql.query(`SELECT * FROM sahl_branch_transfers ORDER BY (CASE WHEN status='in_transit' THEN 0 ELSE 1 END), created_at DESC LIMIT 80`).catch(() => []),
  ]);

  const counts = { pending: 0, claimed: 0, synced: 0, failed: 0, skipped: 0 };
  for (const r of countsRows) {
    if (r.status in counts) counts[r.status] = Number(r.cnt || 0);
  }

  const unmatchedSummary = {
    unmatchedItems: branchItems.filter((i) => !i.product_id).length,
    missingBoxBarcode: branchItems.filter((i) => !i.manufacturer_barcode).length,
    customerConflicts: customerAliases.filter((c) => c.match_status === 'review_needed').length,
    inTransitTransfers: transfers.filter((t) => t.status === 'in_transit').length,
  };

  return {
    config: toPublicSahlConfig(cfg),
    tools: SAHL_TOOL_CATALOG,
    counts,
    orders,
    events,
    audits,
    commands,
    branchItems,
    itemAliases,
    customerAliases,
    transfers,
    unmatchedSummary,
  };
}
