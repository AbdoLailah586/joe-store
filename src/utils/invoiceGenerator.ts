import qrcode from 'qrcode-generator';
import type { Order, PrintTemplateSettings, StoreSettings } from '../types';
import { formatDeliveryAddress } from './deliveryAddress';

export interface ElectronicInvoiceData {
  language?: 'ar' | 'en';
  invoiceNumber: string;
  orderNumber: string;
  issuedAt: string;
  issuedIso: string;
  sellerName: string;
  sellerAddress: string;
  sellerPhone: string;
  commercialRegister: string;
  taxId: string;
  buyerName: string;
  buyerPhone: string;
  buyerAddress: string;
  paymentMethodLabel: string;
  paymentStatusLabel: string;
  items: {
    name: string;
    variant: string;
    quantity: number;
    unitPrice: number;
    lineTotal: number;
  }[];
  subtotal: number;
  discount: number;
  couponCode?: string;
  shippingFee: number;
  vatRate: number;
  vatAmount: number;
  preVatSubtotal: number;
  total: number;
  qrPayload: string;
  qrDataUri: string;
}

function escapeHtml(raw: unknown): string {
  return String(raw ?? '')
    .replace(/&/g, '&amp;')
    .replace(/</g, '&lt;')
    .replace(/>/g, '&gt;')
    .replace(/"/g, '&quot;')
    .replace(/'/g, '&#39;');
}

function generateQrDataUri(payload: string): string {
  try {
    const factory: any = (qrcode as any)?.default || qrcode;
    const qr = factory(0, 'M');
    qr.addData(payload);
    qr.make();
    const svgTag: string = qr.createSvgTag({ cellSize: 4, margin: 1 });
    return `data:image/svg+xml;utf8,${encodeURIComponent(svgTag)}`;
  } catch {
    return '';
  }
}

export function buildElectronicInvoiceData(
  order: Order,
  settings: Partial<StoreSettings>,
  language: string = 'ar'
): ElectronicInvoiceData {
  const en = language === 'en';
  const invoiceNumber = order.invoice_number || `INV-${order.order_number}`;
  const issuedIso = order.created_at || new Date().toISOString();
  const issuedAt = new Date(issuedIso).toLocaleString(en ? 'en-US' : 'ar-EG-u-nu-latn', {
    year: 'numeric',
    month: 'short',
    day: 'numeric',
    hour: '2-digit',
    minute: '2-digit',
  });

  const sellerName = en
    ? (settings.store_name_en || settings.store_name_ar || 'JOE STORE')
    : (settings.store_name_ar || 'جو ستور - JOE STORE');
  const sellerAddress = en
    ? (settings.store_address_en || settings.store_address_ar || 'El Mansoura, Dakahlia, Egypt')
    : (settings.store_address_ar || 'المنصورة، الدقهلية، مصر');
  const sellerPhone = settings.store_phone || '01554826209';
  const commercialRegister = String(settings.commercial_register || '').trim() || (en ? 'Pending Update' : 'قيد التحديث');
  const taxId = String(settings.tax_id || '').trim() || (en ? 'Pending Update' : 'قيد التحديث');

  const vatRateRaw = Number(settings.vat_rate || 0);
  const vatRate = Number.isFinite(vatRateRaw) && vatRateRaw > 0 && vatRateRaw <= 25 ? vatRateRaw : 0;

  const subtotal = Number(order.subtotal || 0);
  const discount = Number(order.discount || 0);
  const shippingFee = Number(order.shipping_fee || 0);
  const total = Number(order.total || Math.max(0, subtotal - discount + shippingFee));

  // Egyptian simplified e-invoice breakdown: net prices include VAT when store registers VAT rate > 0
  const taxableBase = Math.max(0, subtotal - discount);
  const vatAmount = vatRate > 0 ? Math.round((taxableBase * vatRate) / (100 + vatRate)) : 0;
  const preVatSubtotal = Math.max(0, taxableBase - vatAmount);

  const paymentMethodLabel = en
    ? (order.payment_method === 'cod'
        ? 'Cash on Delivery (COD)'
        : order.payment_method === 'instapay'
          ? 'InstaPay'
          : order.payment_method === 'vodafone_cash'
            ? 'Vodafone Cash'
            : 'Online Card Payment')
    : (order.payment_method === 'cod'
        ? 'الدفع عند الاستلام (COD)'
        : order.payment_method === 'instapay'
          ? 'إنستاباي (InstaPay)'
          : order.payment_method === 'vodafone_cash'
            ? 'فودافون كاش'
            : 'بطاقة بنكية أونلاين');

  const isDeposit = order.payment_scope === 'deposit' && Number(order.deposit_amount || 0) > 0;
  const depositAmount = isDeposit ? Number(order.deposit_amount || 0) : 0;

  const paymentStatusLabel = en
    ? (order.payment_status === 'paid' || order.payment_status === 'verified'
        ? 'Paid / Verified'
        : order.payment_status === 'deposit_paid' || isDeposit
          ? `Deposit ${depositAmount.toLocaleString('en-US')} EGP (${order.payment_status === 'deposit_paid' ? 'Paid' : 'Pending Verification'})`
          : 'Due on Delivery')
    : (order.payment_status === 'paid' || order.payment_status === 'verified'
        ? 'مدفوعة / موثقة'
        : order.payment_status === 'deposit_paid' || isDeposit
          ? `عربون ${depositAmount.toLocaleString('en-US')} ج.م (${order.payment_status === 'deposit_paid' ? 'مدفوع' : 'قيد التأكيد'})`
          : 'مستحقة عند الاستلام');

  const qrPayload = [
    `STORE:${sellerName}`,
    `INV:${invoiceNumber}`,
    `ORD:${order.order_number}`,
    `CR:${commercialRegister}`,
    `TAX:${taxId}`,
    `TOTAL:${total.toFixed(2)} EGP`,
    `VAT:${vatAmount.toFixed(2)}`,
    `DATE:${issuedIso}`,
  ].join('|');

  return {
    language: en ? 'en' : 'ar',
    invoiceNumber,
    orderNumber: order.order_number,
    issuedAt,
    issuedIso,
    sellerName,
    sellerAddress,
    sellerPhone,
    commercialRegister,
    taxId,
    buyerName: order.customer_name || (en ? 'JOE Store Customer' : 'عميل جو ستور'),
    buyerPhone: order.customer_phone || '',
    buyerAddress:
      formatDeliveryAddress(order, en ? 'en' : 'ar') || [order.governorate, order.city].filter(Boolean).join(' - '),
    paymentMethodLabel,
    paymentStatusLabel,
    items: (order.items || []).map((item) => {
      const unitPrice = Number(item.product?.price || 0);
      const quantity = Math.max(1, Number(item.quantity || 1));
      const defaultColor = en ? (item.product?.color_en || item.product?.color_ar) : (item.product?.color_ar || item.product?.color_en);
      const variant = [
        item.selected_storage || item.product?.storage,
        item.selected_color || defaultColor,
      ]
        .filter(Boolean)
        .join(' • ');
      return {
        name: en
          ? (item.product?.name_en || item.product?.name_ar || 'Product')
          : (item.product?.name_ar || item.product?.name_en || 'منتج'),
        variant,
        quantity,
        unitPrice,
        lineTotal: unitPrice * quantity,
      };
    }),
    subtotal,
    discount,
    couponCode: order.coupon_code,
    shippingFee,
    vatRate,
    vatAmount,
    preVatSubtotal,
    total,
    qrPayload,
    qrDataUri: generateQrDataUri(qrPayload),
  };
}

export function printElectronicInvoice(inv: ElectronicInvoiceData): boolean {
  if (typeof window === 'undefined') return false;
  const printWin = window.open('', '_blank', 'width=860,height=920');
  if (!printWin) return false;
  try { printWin.opener = null; } catch {}

  const en = inv.language === 'en';
  const cur = en ? 'EGP' : 'ج.م';

  const rowsHtml = inv.items
    .map(
      (item, idx) => `
      <tr>
        <td>${idx + 1}</td>
        <td><strong>${escapeHtml(item.name)}</strong>${
          item.variant ? `<div class="sub">${escapeHtml(item.variant)}</div>` : ''
        }</td>
        <td>${item.quantity}</td>
        <td>${item.unitPrice.toLocaleString('en-US')} ${cur}</td>
        <td><strong>${item.lineTotal.toLocaleString('en-US')} ${cur}</strong></td>
      </tr>`
    )
    .join('');

  const html = `<!doctype html>
<html lang="${en ? 'en' : 'ar'}" dir="${en ? 'ltr' : 'rtl'}">
<head>
<meta charset="utf-8" />
<title>${en ? 'Electronic Invoice' : 'فاتورة إلكترونية'} ${escapeHtml(inv.invoiceNumber)}</title>
<style>
  * { box-sizing: border-box; font-family: 'Cairo', 'Segoe UI', Tahoma, sans-serif; }
  body { margin: 0; padding: 24px; color: #0f172a; background: #fff; }
  .sheet { max-width: 780px; margin: 0 auto; border: 1px solid #cbd5e1; border-radius: 14px; padding: 24px; }
  .header { display: flex; justify-content: space-between; align-items: flex-start; gap: 16px; border-bottom: 2px solid #f59e0b; padding-bottom: 16px; }
  h1 { margin: 0 0 6px; font-size: 22px; }
  .meta { font-size: 12px; color: #475569; line-height: 1.7; }
  .qr { width: 112px; height: 112px; border: 1px solid #e2e8f0; border-radius: 10px; padding: 4px; background: #fff; }
  .grid { display: grid; grid-template-columns: 1fr 1fr; gap: 12px; margin: 16px 0; }
  .box { background: #f8fafc; border: 1px solid #e2e8f0; border-radius: 10px; padding: 12px; font-size: 12px; line-height: 1.7; }
  table { width: 100%; border-collapse: collapse; margin: 14px 0; font-size: 12px; }
  th, td { border-bottom: 1px solid #e2e8f0; padding: 9px 8px; text-align: ${en ? 'left' : 'right'}; }
  th { background: #f1f5f9; font-weight: 800; }
  .sub { font-size: 11px; color: #64748b; }
  .totals { width: 320px; ${en ? 'margin-left: auto' : 'margin-right: auto'}; font-size: 13px; }
  .totals div { display: flex; justify-content: space-between; padding: 5px 0; border-bottom: 1px dashed #e2e8f0; }
  .totals .grand { font-size: 16px; font-weight: 900; border-top: 2px solid #0f172a; border-bottom: none; padding-top: 8px; }
  .foot { margin-top: 18px; padding-top: 12px; border-top: 1px solid #e2e8f0; font-size: 11px; color: #64748b; display: flex; justify-content: space-between; }
  @media print { body { padding: 0; } .sheet { border: none; } }
</style>
</head>
<body>
  <div class="sheet">
    <div class="header">
      <div>
        <h1>${en ? 'Electronic Invoice' : 'فاتورة إلكترونية'} — ${escapeHtml(inv.sellerName)}</h1>
        <div class="meta">
          <div>${en ? 'Invoice No:' : 'رقم الفاتورة:'} <strong>${escapeHtml(inv.invoiceNumber)}</strong> | ${en ? 'Order No:' : 'رقم الطلب:'} <strong>#${escapeHtml(inv.orderNumber)}</strong></div>
          <div>${en ? 'Issued At:' : 'تاريخ الإصدار:'} ${escapeHtml(inv.issuedAt)}</div>
          <div>${en ? 'Commercial Register:' : 'السجل التجاري:'} <strong>${escapeHtml(inv.commercialRegister)}</strong> | ${en ? 'Tax ID:' : 'الرقم الضريبي:'} <strong>${escapeHtml(inv.taxId)}</strong></div>
          <div>${en ? 'Address:' : 'العنوان:'} ${escapeHtml(inv.sellerAddress)} | ${en ? 'Phone:' : 'هاتف:'} <span dir="ltr">${escapeHtml(inv.sellerPhone)}</span></div>
        </div>
      </div>
      ${inv.qrDataUri ? `<img class="qr" src="${escapeHtml(inv.qrDataUri)}" alt="Invoice QR" />` : ''}
    </div>

    <div class="grid">
      <div class="box">
        <strong>${en ? 'Customer Details:' : 'بيانات العميل:'}</strong><br/>
        ${en ? 'Name:' : 'الاسم:'} ${escapeHtml(inv.buyerName)}<br/>
        ${en ? 'Phone:' : 'الهاتف:'} <span dir="ltr">${escapeHtml(inv.buyerPhone)}</span><br/>
        ${en ? 'Address:' : 'العنوان:'} ${escapeHtml(inv.buyerAddress)}
      </div>
      <div class="box">
        <strong>${en ? 'Payment Details:' : 'بيانات الدفع:'}</strong><br/>
        ${en ? 'Method:' : 'الطريقة:'} ${escapeHtml(inv.paymentMethodLabel)}<br/>
        ${en ? 'Status:' : 'الحالة:'} ${escapeHtml(inv.paymentStatusLabel)}
      </div>
    </div>

    <table>
      <thead>
        <tr>
          <th>#</th>
          <th>${en ? 'Product & Specifications' : 'المنتج والمواصفات'}</th>
          <th>${en ? 'Qty' : 'الكمية'}</th>
          <th>${en ? 'Unit Price' : 'سعر الوحدة'}</th>
          <th>${en ? 'Total' : 'الإجمالي'}</th>
        </tr>
      </thead>
      <tbody>${rowsHtml}</tbody>
    </table>

    <div class="totals">
      <div><span>${en ? 'Subtotal:' : 'المجموع الفرعي:'}</span><span>${inv.subtotal.toLocaleString('en-US')} ${cur}</span></div>
      ${inv.discount > 0 ? `<div><span>${en ? 'Discount' : 'الخصم'} ${inv.couponCode ? `(${escapeHtml(inv.couponCode)})` : ''}:</span><span>-${inv.discount.toLocaleString('en-US')} ${cur}</span></div>` : ''}
      ${inv.vatRate > 0 ? `<div><span>${en ? 'Net before VAT:' : 'الصافي قبل الضريبة:'}</span><span>${inv.preVatSubtotal.toLocaleString('en-US')} ${cur}</span></div><div><span>${en ? `VAT (${inv.vatRate}%):` : `ضريبة القيمة المضافة (${inv.vatRate}%):`}</span><span>${inv.vatAmount.toLocaleString('en-US')} ${cur}</span></div>` : ''}
      <div><span>${en ? 'Shipping Fee:' : 'رسوم الشحن:'}</span><span>${inv.shippingFee === 0 ? (en ? 'Free' : 'مجاني') : `${inv.shippingFee.toLocaleString('en-US')} ${cur}`}</span></div>
      <div class="grand"><span>${en ? 'Grand Total:' : 'الإجمالي النهائي:'}</span><span>${inv.total.toLocaleString('en-US')} ${cur}</span></div>
    </div>

    <div class="foot">
      <span>${en ? 'Electronically issued by JOE STORE system' : 'فاتورة إلكترونية صادرة آلياً عبر نظام JOE STORE'}</span>
      <span>${en ? 'Valid for review and warranty upon presentation' : 'صالحة للمراجعة والضمان عند تقديمها'}</span>
    </div>
  </div>
  <script>window.onload = function () { setTimeout(function () { window.print(); }, 180); };</script>
</body>
</html>`;

  printWin.document.open();
  printWin.document.write(html);
  printWin.document.close();
  return true;
}

export const PRINT_PAPER_PRESETS: Record<
  NonNullable<PrintTemplateSettings['paper_preset']>,
  { widthMm: number; heightMm: number; marginMm: number; labelAr: string; labelEn: string }
> = {
  label_100x150: {
    widthMm: 100,
    heightMm: 150,
    marginMm: 3,
    labelAr: 'بوليصة شحن حرارية قياسية (100 × 150 مم)',
    labelEn: 'Thermal Waybill Label (100 × 150 mm)',
  },
  receipt_72: {
    widthMm: 72,
    heightMm: 210,
    marginMm: 2,
    labelAr: 'رول كاشير 80 مم — عرض طباعة 72 مم (72 × 210 مم · ESC/POS)',
    labelEn: 'Thermal Roll 80mm / 72mm Print Area (72 × 210 mm)',
  },
  receipt_80: {
    widthMm: 80,
    heightMm: 210,
    marginMm: 3,
    labelAr: 'رول كاشير حراري 80 مم (80 × 210 مم)',
    labelEn: 'Thermal Receipt Roll 80 mm',
  },
  receipt_58: {
    widthMm: 58,
    heightMm: 190,
    marginMm: 2,
    labelAr: 'رول كاشير صغير 58 مم (58 × 190 مم)',
    labelEn: 'Compact Thermal Roll 58 mm',
  },
  a4: {
    widthMm: 210,
    heightMm: 297,
    marginMm: 10,
    labelAr: 'ورق A4 مكتبي (210 × 297 مم)',
    labelEn: 'Office A4 Sheet (210 × 297 mm)',
  },
  custom: {
    widthMm: 100,
    heightMm: 150,
    marginMm: 3,
    labelAr: 'مقاس مخصص بالملليمتر (عرض × ارتفاع)',
    labelEn: 'Custom Paper Size (mm)',
  },
};

export interface ResolvedPrintSettings {
  auto_print_enabled: boolean;
  paper_preset: NonNullable<PrintTemplateSettings['paper_preset']>;
  paper_width_mm: number;
  paper_height_mm: number;
  margin_mm: number;
  font_scale: number;
  template_mode: NonNullable<PrintTemplateSettings['template_mode']>;
  copies: number;
  show_logo: boolean;
  show_qr: boolean;
  show_prices: boolean;
  show_item_sku: boolean;
  printer_name: string;
  footer_note: string;
}

export function resolvePrintSettings(settings?: Partial<StoreSettings>, language: string = 'ar'): ResolvedPrintSettings {
  const en = language === 'en';
  const raw = settings?.print_settings || {};
  const presetKey = raw.paper_preset && raw.paper_preset in PRINT_PAPER_PRESETS ? raw.paper_preset : 'label_100x150';
  const preset = PRINT_PAPER_PRESETS[presetKey];

  const clampNum = (v: unknown, min: number, max: number, fallback: number) => {
    const n = Number(v);
    if (!Number.isFinite(n)) return fallback;
    return Math.min(max, Math.max(min, n));
  };

  const paper_width_mm =
    presetKey === 'custom'
      ? clampNum(raw.paper_width_mm, 40, 260, preset.widthMm)
      : clampNum(raw.paper_width_mm, 40, 260, preset.widthMm);
  const paper_height_mm =
    presetKey === 'custom'
      ? clampNum(raw.paper_height_mm, 40, 420, preset.heightMm)
      : clampNum(raw.paper_height_mm, 40, 420, preset.heightMm);

  return {
    auto_print_enabled: Boolean(raw.auto_print_enabled),
    paper_preset: presetKey,
    paper_width_mm,
    paper_height_mm,
    margin_mm: clampNum(raw.margin_mm, 0, 25, preset.marginMm),
    font_scale: clampNum(raw.font_scale, 0.7, 1.45, 1),
    template_mode:
      raw.template_mode === 'waybill' || raw.template_mode === 'invoice' || raw.template_mode === 'combined'
        ? raw.template_mode
        : 'combined',
    copies: Math.round(clampNum(raw.copies, 1, 5, 1)),
    show_logo: raw.show_logo !== false,
    show_qr: raw.show_qr !== false,
    show_prices: raw.show_prices !== false,
    show_item_sku: raw.show_item_sku !== false,
    printer_name: String(raw.printer_name || '').trim(),
    footer_note:
      String(raw.footer_note || '').trim() ||
      (en
        ? 'Products are inspected with official JOE STORE warranty — contact customer service above'
        : 'تُراجع المنتجات وتُفحص بالضمان الرسمي من JOE STORE - للتواصل خدمة العملاء أعلاه'),
  };
}

export function buildOrderPrintDocumentHtml(
  order: Order,
  settings: Partial<StoreSettings>,
  opts?: { autoPrint?: boolean; logoSrc?: string; language?: string }
): string {
  const en = opts?.language === 'en';
  const cur = en ? 'EGP' : 'ج.م';
  const cfg = resolvePrintSettings(settings, en ? 'en' : 'ar');
  const inv = buildElectronicInvoiceData(order, settings, en ? 'en' : 'ar');
  const rawOrigin =
    opts?.logoSrc ||
    (typeof window !== 'undefined' && window.location?.origin ? `${window.location.origin}/logo.png` : '/logo.png');
  const origin = /^(https?:\/\/|\/(?!\/))/i.test(String(rawOrigin || '').trim()) ? String(rawOrigin).trim() : '/logo.png';

  const isNarrow = cfg.paper_width_mm <= 85;
  const isWaybillOnly = cfg.template_mode === 'waybill';
  const isInvoiceOnly = cfg.template_mode === 'invoice';
  const printableWidthMm = Math.max(36, cfg.paper_width_mm - cfg.margin_mm * 2);

  const baseFontPx = (isNarrow ? 9.5 : cfg.paper_width_mm <= 120 ? 10.5 : 12.5) * cfg.font_scale;
  const isPrepaid = order.payment_status === 'paid' || order.payment_status === 'verified';
  const isDepositOrder = order.payment_scope === 'deposit' && Number(order.deposit_amount || 0) > 0;
  const depositPaidAmount = isDepositOrder ? Number(order.deposit_amount || 0) : 0;
  const remainingAmountToCollect = isDepositOrder
    ? Math.max(0, Number(order.remaining_amount ?? (inv.total - depositPaidAmount)))
    : inv.total;
  const amountToCollect = isPrepaid ? 0 : remainingAmountToCollect;

  const destinationParts = [order.governorate, order.city].filter(Boolean);
  const landmarkLine = [
    order.landmark ? `${en ? 'Landmark:' : 'علامة مميزة:'} ${order.landmark}` : '',
    order.delivery_instructions ? `${en ? 'Delivery Notes:' : 'ملاحظات المندوب:'} ${order.delivery_instructions}` : '',
    order.notes ? `${en ? 'Order Notes:' : 'ملاحظات الطلب:'} ${order.notes}` : '',
  ]
    .filter(Boolean)
    .join(' | ');

  const secondaryPhone = String(order.customer_secondary_phone || '').trim();
  const itemRowsHtml = (order.items || [])
    .map((item, idx) => {
      const unitPrice = Number(item.product?.price || 0);
      const qty = Math.max(1, Number(item.quantity || 1));
      const lineTotal = unitPrice * qty;
      const defaultColor = en ? (item.product?.color_en || item.product?.color_ar) : (item.product?.color_ar || item.product?.color_en);
      const variant = [
        item.selected_storage || item.product?.storage,
        item.selected_color || defaultColor,
      ]
        .filter(Boolean)
        .join(' • ');
      const skuText = cfg.show_item_sku && item.product?.sku ? `SKU: ${item.product.sku}` : '';
      const productName = en
        ? (item.product?.name_en || item.product?.name_ar || 'Product')
        : (item.product?.name_ar || item.product?.name_en || 'منتج');
      return `
      <tr>
        <td class="c-idx">${idx + 1}</td>
        <td class="c-name">
          <div class="p-title">${escapeHtml(productName)}</div>
          ${variant || skuText ? `<div class="p-sub">${escapeHtml([variant, skuText].filter(Boolean).join(' | '))}</div>` : ''}
        </td>
        <td class="c-qty">×${qty}</td>
        ${
          cfg.show_prices && !isWaybillOnly
            ? `<td class="c-price">${lineTotal.toLocaleString('en-US')} ${cur}</td>`
            : ''
        }
      </tr>`;
    })
    .join('');

  const pageBody = `
  <div class="sheet">
    <header class="head">
      <div class="brand-wrap">
        ${
          cfg.show_logo
            ? `<div class="logo-box"><img src="${escapeHtml(origin)}" alt="JOE STORE" /></div>`
            : ''
        }
        <div>
          <div class="brand-title">JOE STORE</div>
          <div class="brand-sub">${escapeHtml(inv.sellerName)}</div>
          <div class="brand-contact">${en ? 'Customer Care:' : 'خدمة العملاء:'} <strong dir="ltr">${escapeHtml(inv.sellerPhone)}</strong></div>
        </div>
      </div>
      <div class="order-badge">
        <div class="ord-label">${en ? (isWaybillOnly ? 'Shipping Waybill' : isInvoiceOnly ? 'Simplified Tax Invoice' : 'Waybill + Invoice') : (isWaybillOnly ? 'بوليصة شحن' : isInvoiceOnly ? 'فاتورة ضريبية مبسطة' : 'بوليصة + فاتورة')}</div>
        <div class="ord-num" dir="ltr">#${escapeHtml(inv.orderNumber)}</div>
        <div class="ord-inv" dir="ltr">${escapeHtml(inv.invoiceNumber)}</div>
        <div class="ord-date">${escapeHtml(inv.issuedAt)}</div>
      </div>
    </header>

    ${
      !isInvoiceOnly
        ? `
    <section class="waybill">
      <div class="dest-row">
        <span class="dest-pill">${escapeHtml(destinationParts.join(' — ') || (en ? 'Egypt' : 'مصر'))}</span>
        ${order.courier_name ? `<span class="courier-pill">${en ? 'Courier:' : 'الشحن:'} ${escapeHtml(order.courier_name)}</span>` : ''}
      </div>
      <div class="cust-grid">
        <div class="cust-main">
          <div><span class="lbl">${en ? 'Recipient:' : 'المستلم:'}</span> <strong>${escapeHtml(inv.buyerName)}</strong></div>
          <div><span class="lbl">${en ? 'Phone:' : 'الهاتف:'}</span> <strong dir="ltr">${escapeHtml(inv.buyerPhone)}</strong>${secondaryPhone ? ` / <strong dir="ltr">${escapeHtml(secondaryPhone)}</strong>` : ''}</div>
          <div><span class="lbl">${en ? 'Address:' : 'العنوان:'}</span> ${escapeHtml(inv.buyerAddress)}</div>
          ${landmarkLine ? `<div class="notes">${escapeHtml(landmarkLine)}</div>` : ''}
        </div>
      </div>
      <div class="collect-box ${isPrepaid ? 'paid' : 'cod'}">
        <div class="collect-label">${en ? (isPrepaid ? 'Payment Status: Prepaid' : isDepositOrder ? 'Remaining Balance Due on Delivery' : 'Amount Due on Delivery') : (isPrepaid ? 'حالة الدفع: مدفوع مسبقاً' : isDepositOrder ? 'المتبقي المطلوب تحصيله عند الاستلام' : 'المبلغ المطلوب تحصيله عند الاستلام')}</div>
        <div class="collect-val">${en ? (isPrepaid ? '0 EGP (Paid in Full)' : `${amountToCollect.toLocaleString('en-US')} EGP`) : (isPrepaid ? '0 ج.م (مدفوع بالكامل)' : `${amountToCollect.toLocaleString('en-US')} ج.م`)}</div>
        <div class="collect-method">${escapeHtml(inv.paymentMethodLabel)}${isDepositOrder ? ` · ${en ? 'Deposit:' : 'العربون:'} ${depositPaidAmount.toLocaleString('en-US')} ${cur} (${en ? (order.payment_status === 'deposit_paid' ? 'Paid ✓' : 'Pending Review') : (order.payment_status === 'deposit_paid' ? 'مدفوع ✓' : 'قيد المراجعة')})` : ''}</div>
      </div>
    </section>`
        : `
    <section class="waybill">
      <div class="cust-main">
        <div><span class="lbl">${en ? 'Customer:' : 'العميل:'}</span> <strong>${escapeHtml(inv.buyerName)}</strong> — <strong dir="ltr">${escapeHtml(inv.buyerPhone)}</strong></div>
        <div><span class="lbl">${en ? 'Address:' : 'العنوان:'}</span> ${escapeHtml(inv.buyerAddress)}</div>
        <div><span class="lbl">${en ? 'Commercial Reg:' : 'السجل التجاري:'}</span> <strong dir="ltr">${escapeHtml(inv.commercialRegister)}</strong> | <span class="lbl">${en ? 'Tax ID:' : 'الرقم الضريبي:'}</span> <strong dir="ltr">${escapeHtml(inv.taxId)}</strong></div>
      </div>
    </section>`
    }

    <section class="items-sec">
      <table>
        <thead>
          <tr>
            <th>#</th>
            <th>${en ? 'Items' : 'المنتج'} (${(order.items || []).reduce((s, i) => s + Math.max(1, Number(i.quantity || 1)), 0)} ${en ? 'pcs' : 'قطعة'})</th>
            <th>${en ? 'Qty' : 'ك'}</th>
            ${cfg.show_prices && !isWaybillOnly ? `<th>${en ? 'Total' : 'الإجمالي'}</th>` : ''}
          </tr>
        </thead>
        <tbody>${itemRowsHtml}</tbody>
      </table>
    </section>

    ${
      cfg.show_prices && !isWaybillOnly
        ? `
    <section class="totals-sec">
      <div class="t-row"><span>${en ? 'Subtotal:' : 'المجموع الفرعي:'}</span><span>${inv.subtotal.toLocaleString('en-US')} ${cur}</span></div>
      ${inv.discount > 0 ? `<div class="t-row"><span>${en ? 'Discount' : 'الخصم'} ${inv.couponCode ? `(${escapeHtml(inv.couponCode)})` : ''}:</span><span>-${inv.discount.toLocaleString('en-US')} ${cur}</span></div>` : ''}
      ${inv.vatRate > 0 ? `<div class="t-row"><span>${en ? `VAT (${inv.vatRate}% incl.):` : `ض.ق.م (${inv.vatRate}% مدمجة):`}</span><span>${inv.vatAmount.toLocaleString('en-US')} ${cur}</span></div>` : ''}
      <div class="t-row"><span>${en ? 'Shipping & Delivery:' : 'الشحن والتوصيل:'}</span><span>${inv.shippingFee === 0 ? (en ? 'Free' : 'مجاني') : `${inv.shippingFee.toLocaleString('en-US')} ${cur}`}</span></div>
      <div class="t-row grand"><span>${en ? 'Grand Total:' : 'الإجمالي النهائي:'}</span><span>${inv.total.toLocaleString('en-US')} ${cur}</span></div>
      ${
        isDepositOrder
          ? `<div class="t-row"><span>${en ? `Initial Deposit (${order.payment_status === 'deposit_paid' ? 'Paid' : 'Reserved'}):` : `عربون مبدئي (${order.payment_status === 'deposit_paid' ? 'مدفوع' : 'محجوز'}):`}</span><span>-${depositPaidAmount.toLocaleString('en-US')} ${cur}</span></div>
             <div class="t-row"><strong>${en ? 'Balance on Delivery:' : 'المتبقي عند الاستلام:'}</strong><strong>${amountToCollect.toLocaleString('en-US')} ${cur}</strong></div>`
          : ''
      }
    </section>`
        : ''
    }

    <footer class="foot">
      <div class="foot-text">
        <div><strong>${escapeHtml(inv.sellerAddress)}</strong></div>
        <div>${escapeHtml(cfg.footer_note)}</div>
      </div>
      ${
        cfg.show_qr && inv.qrDataUri
          ? `<img class="qr" src="${escapeHtml(inv.qrDataUri)}" alt="QR" />`
          : ''
      }
    </footer>
  </div>`;

  const pagesHtml = Array.from({ length: cfg.copies }, () => `<div class="print-page">${pageBody}</div>`).join('');

  return `<!doctype html>
<html lang="${en ? 'en' : 'ar'}" dir="${en ? 'ltr' : 'rtl'}">
<head>
<meta charset="utf-8" />
<title>JOE STORE - #${escapeHtml(inv.orderNumber)}</title>
<style>
  @page {
    size: ${cfg.paper_width_mm}mm ${cfg.paper_height_mm}mm;
    margin: ${cfg.margin_mm}mm;
  }
  * {
    box-sizing: border-box;
    font-family: 'Cairo', 'Segoe UI', Tahoma, sans-serif;
    -webkit-print-color-adjust: exact;
    print-color-adjust: exact;
  }
  html, body {
    margin: 0;
    padding: 0;
    color: #000;
    background: #fff;
    font-size: ${baseFontPx.toFixed(2)}px;
    line-height: 1.35;
  }
  .print-page {
    width: ${printableWidthMm}mm;
    margin: 0 auto;
    page-break-after: always;
    break-after: page;
  }
  .print-page:last-child {
    page-break-after: auto;
    break-after: auto;
  }
  .sheet {
    border: 1.5px solid #0f172a;
    border-radius: 6px;
    padding: ${isNarrow ? '6px' : '9px'};
    background: #fff;
  }
  .head {
    display: flex;
    justify-content: space-between;
    align-items: center;
    gap: 6px;
    border-bottom: 2px solid #0f172a;
    padding-bottom: 6px;
    margin-bottom: 6px;
  }
  .brand-wrap {
    display: flex;
    align-items: center;
    gap: 6px;
  }
  .logo-box {
    width: ${isNarrow ? '28px' : '36px'};
    height: ${isNarrow ? '28px' : '36px'};
    border-radius: 6px;
    background: #0f172a;
    padding: 3px;
    display: flex;
    align-items: center;
    justify-content: center;
    flex-shrink: 0;
  }
  .logo-box img {
    width: 100%;
    height: 100%;
    object-fit: contain;
  }
  .brand-title {
    font-weight: 900;
    font-size: 1.15em;
    letter-spacing: 0.08em;
    color: #0f172a;
  }
  .brand-sub {
    font-size: 0.78em;
    color: #334155;
    font-weight: 700;
  }
  .brand-contact {
    font-size: 0.8em;
    color: #0f172a;
  }
  .order-badge {
    text-align: ${en ? 'right' : 'left'};
    flex-shrink: 0;
  }
  .ord-label {
    font-size: 0.72em;
    font-weight: 800;
    background: #f59e0b;
    color: #000;
    padding: 1px 6px;
    border-radius: 4px;
    display: inline-block;
    margin-bottom: 2px;
  }
  .ord-num {
    font-weight: 900;
    font-size: 1.15em;
    font-family: monospace;
  }
  .ord-inv, .ord-date {
    font-size: 0.72em;
    color: #334155;
  }
  .waybill {
    border: 1px solid #cbd5e1;
    border-radius: 5px;
    padding: ${isNarrow ? '5px' : '7px'};
    background: #f8fafc;
    margin-bottom: 6px;
  }
  .dest-row {
    display: flex;
    flex-wrap: wrap;
    justify-content: space-between;
    align-items: center;
    gap: 4px;
    margin-bottom: 4px;
  }
  .dest-pill {
    background: #0f172a;
    color: #fff;
    font-weight: 900;
    font-size: 0.95em;
    padding: 2px 7px;
    border-radius: 4px;
  }
  .courier-pill {
    font-size: 0.75em;
    font-weight: 800;
    border: 1px solid #0f172a;
    padding: 1px 5px;
    border-radius: 4px;
  }
  .cust-main {
    font-size: 0.9em;
    line-height: 1.4;
  }
  .cust-main .lbl {
    color: #475569;
    font-weight: 700;
  }
  .notes {
    margin-top: 3px;
    padding: 3px 5px;
    ${en ? 'border-left: 2px solid #f59e0b;' : 'border-right: 2px solid #f59e0b;'}
    background: #fffbeb;
    font-size: 0.85em;
    font-weight: 700;
  }
  .collect-box {
    margin-top: 5px;
    padding: 4px 6px;
    border-radius: 4px;
    border: 1.5px solid #0f172a;
    display: flex;
    justify-content: space-between;
    align-items: center;
    flex-wrap: wrap;
    gap: 4px;
  }
  .collect-box.cod {
    background: #fef3c7;
  }
  .collect-box.paid {
    background: #ecfdf5;
  }
  .collect-label {
    font-size: 0.78em;
    font-weight: 800;
  }
  .collect-val {
    font-size: 1.15em;
    font-weight: 900;
  }
  .collect-method {
    font-size: 0.72em;
    color: #334155;
    width: 100%;
  }
  .items-sec table {
    width: 100%;
    border-collapse: collapse;
    font-size: 0.88em;
    margin-bottom: 6px;
  }
  .items-sec th, .items-sec td {
    border-bottom: 1px dashed #cbd5e1;
    padding: ${isNarrow ? '3px 2px' : '4px 4px'};
    text-align: ${en ? 'left' : 'right'};
    vertical-align: top;
  }
  .items-sec th {
    background: #e2e8f0;
    font-weight: 900;
    border-bottom: 1.5px solid #0f172a;
  }
  .c-idx { width: 18px; font-family: monospace; color: #475569; }
  .c-qty { width: 28px; text-align: center !important; font-weight: 900; font-family: monospace; }
  .c-price { width: 64px; text-align: ${en ? 'right' : 'left'} !important; font-weight: 800; white-space: nowrap; }
  .p-title { font-weight: 800; }
  .p-sub { font-size: 0.8em; color: #475569; }
  .totals-sec {
    border-top: 1.5px solid #0f172a;
    padding-top: 4px;
    margin-bottom: 6px;
    font-size: 0.88em;
  }
  .t-row {
    display: flex;
    justify-content: space-between;
    padding: 1.5px 0;
  }
  .t-row.grand {
    border-top: 1.5px solid #0f172a;
    margin-top: 2px;
    padding-top: 3px;
    font-size: 1.12em;
    font-weight: 900;
  }
  .foot {
    border-top: 1px solid #cbd5e1;
    padding-top: 5px;
    display: flex;
    justify-content: space-between;
    align-items: center;
    gap: 6px;
  }
  .foot-text {
    font-size: 0.74em;
    color: #334155;
    line-height: 1.35;
  }
  .qr {
    width: ${isNarrow ? '46px' : '56px'};
    height: ${isNarrow ? '46px' : '56px'};
    border: 1px solid #0f172a;
    padding: 2px;
    background: #fff;
    flex-shrink: 0;
  }
  ${
    isNarrow
      ? `
  .sheet { border: 1.5px solid #000; border-radius: 4px; padding: 5px; }
  .head { border-bottom: 2px solid #000; gap: 4px; }
  .brand-wrap { min-width: 0; flex: 1; }
  .brand-title { font-size: 1.08em; color: #000; }
  .brand-sub, .brand-contact, .ord-inv, .ord-date, .cust-main .lbl, .p-sub, .collect-method, .foot-text { color: #000 !important; }
  .ord-label { background: #000; color: #fff; border: 1px solid #000; }
  .waybill { background: #fff; border: 1.5px solid #000; padding: 5px; }
  .dest-pill { background: #000; color: #fff; }
  .notes { background: #fff; border: 1px dashed #000; border-right: 3px solid #000; }
  .collect-box, .collect-box.cod, .collect-box.paid { background: #fff; border: 2px solid #000; }
  .items-sec th { background: #fff; color: #000; border-top: 1.5px solid #000; border-bottom: 1.5px solid #000; }
  .items-sec td { border-bottom: 1px dashed #000; }
  .c-idx { color: #000; width: 15px; }
  .c-qty { width: 24px; }
  .c-price { width: 54px; }
  .totals-sec, .t-row.grand { border-color: #000; }
  .foot { border-top: 1.5px solid #000; }
  .qr { border-color: #000; }
  `
      : ''
  }
</style>
</head>
<body>
  ${pagesHtml}
  ${
    opts?.autoPrint
      ? '<script>window.onload = function () { setTimeout(function () { window.print(); }, 180); };</script>'
      : ''
  }
</body>
</html>`;
}

export function printOrderDocument(
  order: Order,
  settings: Partial<StoreSettings>,
  opts?: { useIframe?: boolean; language?: string }
): boolean {
  if (typeof window === 'undefined' || typeof document === 'undefined') return false;

  if (!opts?.useIframe) {
    const html = buildOrderPrintDocumentHtml(order, settings, { autoPrint: true, language: opts?.language });
    const win = window.open('', '_blank', 'width=860,height=920');
    if (win) {
      try { win.opener = null; } catch {}
      win.document.open();
      win.document.write(html);
      win.document.close();
      return true;
    }
  }

  const htmlForFrame = buildOrderPrintDocumentHtml(order, settings, { autoPrint: false, language: opts?.language });
  const frameId = 'joe-auto-print-frame';
  let frame = document.getElementById(frameId) as HTMLIFrameElement | null;
  if (!frame) {
    frame = document.createElement('iframe');
    frame.id = frameId;
    frame.setAttribute('aria-hidden', 'true');
    frame.style.position = 'fixed';
    frame.style.width = '0';
    frame.style.height = '0';
    frame.style.border = '0';
    frame.style.opacity = '0';
    frame.style.pointerEvents = 'none';
    document.body.appendChild(frame);
  }

  let triggered = false;
  const trigger = () => {
    if (triggered) return;
    triggered = true;
    try {
      frame?.contentWindow?.focus();
      frame?.contentWindow?.print();
    } catch {
      // Ignore if host browser suppresses silent frame print
    }
  };

  frame.onload = () => {
    setTimeout(trigger, 120);
  };

  const doc = frame.contentDocument || frame.contentWindow?.document;
  if (!doc) return false;
  doc.open();
  doc.write(htmlForFrame);
  doc.close();
  setTimeout(trigger, 320);
  return true;
}

export function buildSampleOrderForPrintPreview(settings?: Partial<StoreSettings>): Order {
  const now = new Date().toISOString();
  return {
    id: 'sample-print-order',
    order_number: 'JOE-SAMPLE-01',
    invoice_number: 'INV-JOE-SAMPLE-01',
    customer_name: 'عميل تجريبي — أحمد محمود',
    customer_phone: settings?.store_phone || '01554826209',
    customer_whatsapp: settings?.store_phone || '01554826209',
    governorate: 'الدقهلية',
    city: 'المنصورة',
    address_details: 'شارع الإمام محمد عبده - ناصية آمون - برج الأمون الدور 2',
    landmark: 'أمام بوابة الفرع الرئيسي',
    delivery_instructions: 'الاتصال قبل الوصول بـ 15 دقيقة',
    items: [
      {
        product: {
          id: 'sample-1',
          name_ar: 'شاحن Anker 30W GaN أبيض أصلي',
          name_en: 'Anker 30W GaN Charger',
          sku: 'ANK-30W-WHT',
          price: 850,
        } as any,
        quantity: 1,
        selected_color: 'أبيض',
      },
      {
        product: {
          id: 'sample-2',
          name_ar: 'كابل iPhone Anker PowerLine USB-C',
          name_en: 'Anker PowerLine USB-C Cable',
          sku: 'ANK-CBL-240',
          price: 450,
        } as any,
        quantity: 2,
        selected_color: 'أسود',
      },
    ],
    subtotal: 1750,
    shipping_fee: 60,
    discount: 100,
    coupon_code: 'JOE100',
    total: 1710,
    payment_method: 'cod',
    payment_status: 'unpaid',
    order_status: 'confirmed',
    whatsapp_notification_sent: false,
    created_at: now,
    updated_at: now,
  };
}
