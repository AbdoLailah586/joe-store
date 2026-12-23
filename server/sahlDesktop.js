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
    sahl_exe_path: 'C:\\SAHL\\Program\\Sahl.exe',
    sahl_user: 'مدير النظام',
    baseline_since_iso: new Date().toISOString(),
    force_foreground: true,
    lock_user_input: true,
    lock_mode: 'll_hook',
    max_lock_seconds: 90,
    show_lock_banner: true,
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
      watch_sales_invoices: true,
      watch_accounts_balance: false,
      watch_treasury_moves: false,
      auto_apply_stock_to_store: false,
      auto_apply_price_to_store: false,
      safety_buffer: 0,
      hide_when_zero: true,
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
      await sql.query(`DROP INDEX IF EXISTS idx_sahl_d_orders_order_id;`).catch(() => {});
      await sql.query(`CREATE UNIQUE INDEX IF NOT EXISTS idx_sahl_d_orders_order_action ON sahl_desktop_orders (order_id, action_type);`);
      await sql.query(`CREATE INDEX IF NOT EXISTS idx_sahl_d_orders_status ON sahl_desktop_orders (status, created_at);`);

      await sql.query(`
        CREATE TABLE IF NOT EXISTS sahl_desktop_events (
          event_id VARCHAR(120) PRIMARY KEY,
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
          kind VARCHAR(48) NOT NULL,
          payload_json JSONB NOT NULL DEFAULT '{}'::jsonb,
          status VARCHAR(24) NOT NULL DEFAULT 'pending',
          result_text TEXT NOT NULL DEFAULT '',
          created_at TIMESTAMPTZ NOT NULL DEFAULT NOW(),
          completed_at TIMESTAMPTZ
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
  return {
    ...defaults,
    ...existing,
    agent_token: String(existing.agent_token || defaults.agent_token),
    treasury_map: { ...defaults.treasury_map, ...(existing.treasury_map || {}) },
    treasury_fallbacks: Array.isArray(existing.treasury_fallbacks) && existing.treasury_fallbacks.length
      ? existing.treasury_fallbacks
      : defaults.treasury_fallbacks,
    reverse_sync: normalizeReverseSyncTiming({ ...defaults.reverse_sync, ...(existing.reverse_sync || {}) }),
    workflows: mergedWf.workflows,
    workflows_updated_at: mergedWf.added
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

export async function enqueueOrderToSahlDesktop(sql, input) {
  await ensureSahlDesktopTables(sql);
  const items = (input.items || []).map((line) => {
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
      quantity: Math.max(0.001, Number(line?.quantity || 1)),
      unitPrice: Math.max(0, Number(line?.unitPrice ?? line?.price ?? p?.price ?? 0)),
    };
  }).filter((l) => Boolean(l.barcode || l.productId));

  const validActions = new Set(['sale', 'cancel_sale', 'sales_return', 'purchase', 'stock_adjust']);
  const actionType = validActions.has(String(input.actionType || '')) ? String(input.actionType) : 'sale';
  const targetSahlInvoice = input.targetSahlInvoice ? String(input.targetSahlInvoice).trim().slice(0, 64) : null;

  if (!input.orderId || (actionType !== 'cancel_sale' && items.length === 0)) {
    return { queued: false, duplicate: false };
  }

  const computedTotal = round2(items.reduce((s, l) => s + l.quantity * l.unitPrice, 0));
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
       id, order_id, order_number, action_type, target_sahl_invoice, source, customer_name, customer_phone, customer_address,
       payment_method, total_amount, paid_amount, remaining_amount, items_json, notes, status
     ) VALUES ($1,$2,$3,$4,$5,$6,$7,$8,$9,$10,$11,$12,$13,$14::jsonb,$15,'pending')
     ON CONFLICT (order_id, action_type) DO NOTHING
     RETURNING id, order_id, action_type`,
    [
      id,
      String(input.orderId),
      String(input.orderNumber || input.orderId),
      actionType,
      targetSahlInvoice,
      String(input.source || 'joe_store'),
      String(input.customerName || ''),
      String(input.customerPhone || ''),
      String(input.customerAddress || ''),
      mapJoePaymentMethod(input.paymentMethod),
      totalAmount,
      paidAmount,
      remainingAmount,
      JSON.stringify(items),
      String(input.notes || ''),
    ]
  );
  if (rows.length > 0) return { queued: true, duplicate: false, id: rows[0].id, actionType };
  return { queued: false, duplicate: true, actionType };
}

/**
 * Called whenever an order is cancelled on Joe Store (by customer, WhatsApp, admin, or delivery refusal):
 * - If the sale never reached Sahl (pending / failed), marks it 'skipped' immediately.
 * - If the sale was already synced to Sahl (or is currently claimed mid-flight), queues a 'cancel_sale' job
 *   so the Sahl Desktop Agent deletes that invoice in Sahl and restores its inventory automatically.
 */
export async function enqueueCancelToSahlDesktop(sql, input) {
  await ensureSahlDesktopTables(sql);
  const rawOrderId = String(input?.orderId || '').trim();
  const rawOrderNumber = String(input?.orderNumber || '').trim();
  if (!rawOrderId && !rawOrderNumber) return { action: 'noop' };

  const saleRows = await sql.query(
    `SELECT * FROM sahl_desktop_orders
     WHERE action_type = 'sale' AND (order_id = $1 OR order_number = $2)
     ORDER BY created_at DESC LIMIT 1`,
    [rawOrderId || rawOrderNumber, rawOrderNumber || rawOrderId]
  );
  if (!saleRows.length) return { action: 'not_queued_yet' };
  const sale = saleRows[0];

  if (sale.status === 'pending' || sale.status === 'failed') {
    await sql.query(
      `UPDATE sahl_desktop_orders
       SET status='skipped', last_error=$2, updated_at=NOW()
       WHERE id=$1 AND status IN ('pending', 'failed')`,
      [sale.id, `تم إلغاء الطلب على الموقع قبل تسجيله في سهل (${String(input?.reason || 'إلغاء')})`.slice(0, 400)]
    );
    return { action: 'skipped_unsynced', orderId: sale.order_id };
  }

  if (sale.status === 'skipped') {
    return { action: 'already_skipped', orderId: sale.order_id };
  }

  // Sale is 'synced' (has sahl_invoice_number) or 'claimed' (in progress right now) -> queue cancel_sale
  const targetInv = sale.sahl_invoice_number ? String(sale.sahl_invoice_number).trim() : null;
  const items = Array.isArray(input?.items) && input.items.length
    ? input.items
    : (Array.isArray(sale.items_json) ? sale.items_json : []);

  const queued = await enqueueOrderToSahlDesktop(sql, {
    orderId: sale.order_id,
    orderNumber: sale.order_number,
    actionType: 'cancel_sale',
    targetSahlInvoice: targetInv,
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
  return { action: queued.queued ? 'queued_cancel' : 'cancel_already_queued', targetSahlInvoice: targetInv, ...queued };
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
    const rawItems = Array.isArray(ord.items) ? ord.items : [];
    const itemsTotal = round2(rawItems.reduce((s, l) => s + Number(l?.quantity || 0) * Number(l?.product?.price ?? l?.price ?? 0), 0));
    const isPaid = ['paid', 'verified'].includes(String(ord.payment_status || '').toLowerCase());
    const paidAmount = isPaid || cfg?.unpaid_policy === 'paid_to_treasury' ? itemsTotal : 0;
    const enq = await enqueueOrderToSahlDesktop(sql, {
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
    });
    if (enq.queued) queuedMissing++;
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
  const stillFailed = Number(cMap.get('failed') || 0);

  const summary = `فحص ${ordRows.length} طلب | ناقص أُضيف: ${queuedMissing} | معلق أُعيد: ${stuck.length} | فاشل أُعيد: ${failed.length} | مكتمل: ${alreadySynced} | انتظار: ${stillPending}`;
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
      JSON.stringify({ stuckIds: stuck.map((r) => r.order_id), failedIds: failed.map((r) => r.order_id) }),
    ]
  );

  return { ok: true, audit: inserted[0] };
}

export async function applySingleReverseEventToStore(sql, eventRow, revCfg) {
  const payload = eventRow?.payload_json && typeof eventRow.payload_json === 'object' ? eventRow.payload_json : {};
  const entityType = String(eventRow?.entity_type || '');
  if (!['item_stock', 'item_price'].includes(entityType)) {
    return { applied: false, note: 'الحدث معلوماتي فقط (فواتير / حسابات / خزينة)' };
  }
  const barcode = String(payload.barcode || '').trim();
  const code = String(payload.code || '').trim();
  const key = String(eventRow.entity_key || '').trim();

  const matches = await sql.query(
    `SELECT id, stock_quantity, price, is_active FROM products
     WHERE id = $1
        OR specs->>'الباركود الدولي' = ANY($2::text[])
        OR specs->'__product_data'->>'sku' = ANY($2::text[])
        OR specs->'__product_data'->>'source_item_code' = ANY($2::text[])
     LIMIT 1`,
    [key, [barcode, code, key].filter(Boolean)]
  );
  if (!matches.length) {
    return { applied: false, note: `لم يتم العثور على منتج مطابق في Joe Store (${key})` };
  }
  const prod = matches[0];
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
  const sets = ['updated_at = NOW()'];
  const params = [];
  const notes = [];

  if (payload.stockQuantity != null && Number.isFinite(Number(payload.stockQuantity))) {
    const buffer = Math.max(0, Number(revCfg?.safety_buffer || 0));
    const nextQty = Math.max(0, Math.floor(Number(payload.stockQuantity)) - buffer);
    params.push(nextQty);
    sets.push(`stock_quantity = $${params.length}`);
    if (revCfg?.hide_when_zero) {
      params.push(nextQty > 0);
      sets.push(`is_active = $${params.length}`);
    }
    notes.push(`مخزون→${nextQty}`);
  }
  if (payload.price != null && Number(payload.price) > 0 && revCfg?.auto_apply_price_to_store) {
    const nextPrice = round2(Number(payload.price));
    params.push(nextPrice);
    sets.push(`price = $${params.length}`);
    notes.push(`سعر→${nextPrice}`);
  }

  if (params.length === 0) {
    return { applied: false, note: 'لا توجد حقول مفعّلة للتطبيق التلقائي' };
  }

  params.push(prod.id);
  await sql.query(`UPDATE products SET ${sets.join(', ')} WHERE id = $${params.length}`, params);
  const note = `تم التحديث في المتجر (${prod.id}): ${notes.join(' | ')}`;
  await sql.query(
    `UPDATE sahl_desktop_events SET applied_to_store = TRUE, apply_note = $2, applied_at = NOW() WHERE event_id = $1`,
    [eventRow.event_id, note]
  );
  return { applied: true, note };
}

export async function ingestSahlDesktopEvents(sql, events, cfg) {
  await ensureSahlDesktopTables(sql);
  const revCfg = cfg?.reverse_sync || {};
  let inserted = 0;
  let applied = 0;
  let suppressed = 0;

  for (const ev of (Array.isArray(events) ? events : []).slice(0, 120)) {
    const eventId = String(ev?.eventId || `rev-${randomUUID().slice(0, 12)}`);
    const entityType = String(ev?.entityType || 'unknown');
    const entityKey = String(ev?.entityKey || '');
    const eventKind = String(ev?.eventKind || 'updated');
    const origin = String(ev?.origin || 'sahl_desktop');
    const payload = ev?.payload && typeof ev.payload === 'object' ? ev.payload : {};

    const rows = await sql.query(
      `INSERT INTO sahl_desktop_events (event_id, entity_type, entity_key, event_kind, origin, payload_json, apply_note)
       VALUES ($1,$2,$3,$4,$5,$6::jsonb,$7)
       ON CONFLICT (event_id) DO NOTHING
       RETURNING *`,
      [
        eventId, entityType, entityKey, eventKind, origin, JSON.stringify(payload),
        origin === 'agent' ? 'تم تجاهل الصدى (عملية نفذها البوت نفسه)' : '',
      ]
    );
    if (!rows.length) continue;
    inserted++;

    if (origin === 'agent') {
      suppressed++;
      continue;
    }

    const shouldAutoApply =
      (entityType === 'item_stock' && revCfg.auto_apply_stock_to_store) ||
      (entityType === 'item_price' && revCfg.auto_apply_price_to_store);

    if (shouldAutoApply && revCfg.conflict_policy !== 'manual_review') {
      const res = await applySingleReverseEventToStore(sql, rows[0], revCfg);
      if (res.applied) applied++;
    }
  }

  return { ok: true, inserted, applied, suppressed };
}

export async function getSahlSyncDashboardData(sql, cfg) {
  await ensureSahlDesktopTables(sql);
  const [countsRows, orders, events, audits, commands] = await Promise.all([
    sql.query(`SELECT status, COUNT(*)::int AS cnt FROM sahl_desktop_orders GROUP BY status`),
    sql.query(`SELECT * FROM sahl_desktop_orders ORDER BY created_at DESC LIMIT 60`),
    sql.query(`SELECT * FROM sahl_desktop_events ORDER BY created_at DESC LIMIT 60`),
    sql.query(`SELECT * FROM sahl_desktop_audits ORDER BY created_at DESC LIMIT 20`),
    sql.query(`SELECT * FROM sahl_desktop_commands ORDER BY created_at DESC LIMIT 15`),
  ]);

  const counts = { pending: 0, claimed: 0, synced: 0, failed: 0, skipped: 0 };
  for (const r of countsRows) {
    if (r.status in counts) counts[r.status] = Number(r.cnt || 0);
  }

  return {
    config: toPublicSahlConfig(cfg),
    tools: SAHL_TOOL_CATALOG,
    counts,
    orders,
    events,
    audits,
    commands,
  };
}
