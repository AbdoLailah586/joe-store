#!/usr/bin/env node
/**
 * JOE STORE - Branch Auto-Print Station Agent (Windows)
 * Polls the live store server for incoming orders and sends immediate print jobs
 * to the connected thermal/waybill/laser printer using Admin Dashboard dimensions.
 */
import fs from 'node:fs';
import path from 'node:path';
import os from 'node:os';
import { execFileSync, spawnSync } from 'node:child_process';
import readline from 'node:readline/promises';
import { createRequire } from 'node:module';

const require = createRequire(import.meta.url);
const CONFIG_PATH = path.resolve(process.cwd(), 'branch_print_config.json');
const PID_FILE = path.join(os.tmpdir(), 'joe-branch-print-agent.pid');

const PAPER_PRESETS = {
  label_100x150: { widthMm: 100, heightMm: 150, marginMm: 3 },
  receipt_72: { widthMm: 72, heightMm: 210, marginMm: 2 },
  receipt_80: { widthMm: 80, heightMm: 210, marginMm: 3 },
  receipt_58: { widthMm: 58, heightMm: 190, marginMm: 2 },
  a4: { widthMm: 210, heightMm: 297, marginMm: 10 },
  custom: { widthMm: 100, heightMm: 150, marginMm: 3 },
};

function escapeHtml(raw) {
  return String(raw ?? '')
    .replace(/&/g, '&amp;')
    .replace(/</g, '&lt;')
    .replace(/>/g, '&gt;')
    .replace(/"/g, '&quot;')
    .replace(/'/g, '&#39;');
}

function clampNum(v, min, max, fallback) {
  const n = Number(v);
  if (!Number.isFinite(n)) return fallback;
  return Math.min(max, Math.max(min, n));
}

function resolvePrintConfig(settings, overrideHeightMm) {
  const raw = settings?.print_settings || {};
  const presetKey = raw.paper_preset && PAPER_PRESETS[raw.paper_preset] ? raw.paper_preset : 'label_100x150';
  const preset = PAPER_PRESETS[presetKey];
  const baseHeight = clampNum(raw.paper_height_mm, 40, 420, preset.heightMm);
  return {
    auto_print_enabled: Boolean(raw.auto_print_enabled),
    paper_preset: presetKey,
    paper_width_mm: clampNum(raw.paper_width_mm, 40, 260, preset.widthMm),
    paper_height_mm: clampNum(overrideHeightMm ?? baseHeight, 40, 420, baseHeight),
    margin_mm: clampNum(raw.margin_mm, 0, 25, preset.marginMm),
    font_scale: clampNum(raw.font_scale, 0.7, 1.45, 1),
    template_mode: ['combined', 'waybill', 'invoice'].includes(raw.template_mode) ? raw.template_mode : 'combined',
    copies: Math.round(clampNum(raw.copies, 1, 5, 1)),
    show_logo: raw.show_logo !== false,
    show_qr: raw.show_qr !== false,
    show_prices: raw.show_prices !== false,
    show_item_sku: raw.show_item_sku !== false,
    printer_name: String(raw.printer_name || '').trim(),
    footer_note:
      String(raw.footer_note || '').trim() ||
      'تُراجع المنتجات وتُفحص بالضمان الرسمي من JOE STORE - للتواصل خدمة العملاء أعلاه',
  };
}

function tryQrDataUri(payload) {
  try {
    const qrcode = require('qrcode-generator');
    const factory = qrcode?.default || qrcode;
    const qr = factory(0, 'M');
    qr.addData(payload);
    qr.make();
    return `data:image/svg+xml;utf8,${encodeURIComponent(qr.createSvgTag({ cellSize: 4, margin: 1 }))}`;
  } catch {
    return '';
  }
}

async function resolveLogoDataUri(storeUrl) {
  const localLogo = path.resolve(process.cwd(), 'public', 'logo.png');
  try {
    if (fs.existsSync(localLogo)) {
      return `data:image/png;base64,${fs.readFileSync(localLogo).toString('base64')}`;
    }
  } catch {}
  try {
    const res = await fetch(`${storeUrl.replace(/\/+$/, '')}/logo.png`, {
      headers: { 'User-Agent': 'JOE-Store-Branch-Print-Agent/1.1' },
    });
    if (res.ok) {
      const buf = Buffer.from(await res.arrayBuffer());
      return `data:image/png;base64,${buf.toString('base64')}`;
    }
  } catch {}
  return '';
}

function buildPrintableHtml(order, settings, logoDataUri, opts = {}) {
  const cfg = resolvePrintConfig(settings, opts.overrideHeightMm);
  const sellerName = settings?.store_name_ar || 'جو ستور - JOE STORE';
  const sellerAddress = settings?.store_address_ar || 'المنصورة، الدقهلية، مصر';
  const sellerPhone = settings?.store_phone || '01554826209';
  const cr = String(settings?.commercial_register || '').trim() || 'قيد التحديث';
  const tax = String(settings?.tax_id || '').trim() || 'قيد التحديث';

  const vatRateRaw = Number(settings?.vat_rate || 0);
  const vatRate = Number.isFinite(vatRateRaw) && vatRateRaw > 0 && vatRateRaw <= 25 ? vatRateRaw : 0;

  const subtotal = Number(order.subtotal || 0);
  const discount = Number(order.discount || 0);
  const shippingFee = Number(order.shipping_fee || 0);
  const total = Number(order.total || Math.max(0, subtotal - discount + shippingFee));
  const taxableBase = Math.max(0, subtotal - discount);
  const vatAmount = vatRate > 0 ? Math.round((taxableBase * vatRate) / (100 + vatRate)) : 0;
  const invoiceNumber = order.invoice_number || `INV-${order.order_number}`;
  const issuedIso = order.created_at || new Date().toISOString();
  const issuedAt = new Date(issuedIso).toLocaleString('ar-EG', {
    year: 'numeric',
    month: 'short',
    day: 'numeric',
    hour: '2-digit',
    minute: '2-digit',
  });

  const qrUri = cfg.show_qr
    ? tryQrDataUri(`STORE:${sellerName}|INV:${invoiceNumber}|ORD:${order.order_number}|CR:${cr}|TAX:${tax}|TOTAL:${total.toFixed(2)} EGP|VAT:${vatAmount.toFixed(2)}|DATE:${issuedIso}`)
    : '';

  const isNarrow = cfg.paper_width_mm <= 85;
  const isWaybillOnly = cfg.template_mode === 'waybill';
  const isInvoiceOnly = cfg.template_mode === 'invoice';
  const printableWidthMm = Math.max(36, cfg.paper_width_mm - cfg.margin_mm * 2);
  const baseFontPx = (isNarrow ? 9.8 : cfg.paper_width_mm <= 120 ? 10.5 : 12.5) * cfg.font_scale;
  const isPrepaid = order.payment_status === 'paid' || order.payment_status === 'verified';
  const isDeposit = order.payment_scope === 'deposit' && Number(order.deposit_amount || 0) > 0;
  const depositPaid = isDeposit ? Number(order.deposit_amount || 0) : 0;
  const remainingCollect = isPrepaid
    ? 0
    : isDeposit
      ? Math.max(0, Number(order.remaining_amount ?? (total - depositPaid)))
      : total;
  const addressParts = [order.governorate, order.city, order.address_details || order.street]
    .filter(Boolean)
    .join(' - ');
  const secondaryPhone = String(order.customer_secondary_phone || '').trim();
  const landmarkLine = [
    order.landmark ? `علامة مميزة: ${order.landmark}` : '',
    order.delivery_instructions ? `ملاحظات المندوب: ${order.delivery_instructions}` : '',
    order.notes ? `ملاحظات الطلب: ${order.notes}` : '',
  ]
    .filter(Boolean)
    .join(' | ');

  const methodLabel =
    order.payment_method === 'cod'
      ? 'الدفع عند الاستلام (COD)'
      : order.payment_method === 'instapay'
        ? 'إنستاباي (InstaPay)'
        : order.payment_method === 'vodafone_cash'
          ? 'فودافون كاش'
          : 'بطاقة بنكية أونلاين';

  const items = Array.isArray(order.items) ? order.items : [];
  const totalPieces = items.reduce((s, i) => s + Math.max(1, Number(i?.quantity || 1)), 0);
  const itemRows = items
    .map((item, idx) => {
      const qty = Math.max(1, Number(item?.quantity || 1));
      const unitPrice = Number(item?.product?.price || 0);
      const lineTotal = unitPrice * qty;
      const variant = [item?.selected_storage || item?.product?.storage, item?.selected_color || item?.product?.color_ar]
        .filter(Boolean)
        .join(' • ');
      const skuText = cfg.show_item_sku && item?.product?.sku ? `SKU: ${item.product.sku}` : '';
      return `<tr>
        <td class="c-idx">${idx + 1}</td>
        <td class="c-name">
          <div class="p-title">${escapeHtml(item?.product?.name_ar || item?.product?.name_en || 'منتج')}</div>
          ${variant || skuText ? `<div class="p-sub">${escapeHtml([variant, skuText].filter(Boolean).join(' | '))}</div>` : ''}
        </td>
        <td class="c-qty">×${qty}</td>
        ${cfg.show_prices && !isWaybillOnly ? `<td class="c-price">${lineTotal.toLocaleString('en-US')} ج.م</td>` : ''}
      </tr>`;
    })
    .join('');

  const pageBody = `
  <div class="sheet">
    <header class="head">
      <div class="brand-wrap">
        ${cfg.show_logo && logoDataUri ? `<div class="logo-box"><img src="${logoDataUri}" alt="JOE STORE" /></div>` : ''}
        <div class="brand-txt">
          <div class="brand-title">JOE STORE</div>
          <div class="brand-sub">${escapeHtml(sellerName)}</div>
          <div class="brand-contact">خدمة العملاء: <strong dir="ltr">${escapeHtml(sellerPhone)}</strong></div>
        </div>
      </div>
      <div class="order-badge">
        <div class="ord-label">${isWaybillOnly ? 'بوليصة شحن' : isInvoiceOnly ? 'فاتورة' : 'بوليصة + فاتورة'}</div>
        <div class="ord-num" dir="ltr">#${escapeHtml(order.order_number)}</div>
        <div class="ord-inv" dir="ltr">${escapeHtml(invoiceNumber)}</div>
        <div class="ord-date">${escapeHtml(issuedAt)}</div>
      </div>
    </header>
    ${
      !isInvoiceOnly
        ? `<section class="waybill">
            <div class="dest-row">
              <span class="dest-pill">${escapeHtml([order.governorate, order.city].filter(Boolean).join(' — ') || 'مصر')}</span>
              ${order.courier_name ? `<span class="courier-pill">الشحن: ${escapeHtml(order.courier_name)}</span>` : ''}
            </div>
            <div class="cust-main">
              <div><span class="lbl">المستلم:</span> <strong>${escapeHtml(order.customer_name || 'عميل')}</strong></div>
              <div><span class="lbl">الهاتف:</span> <strong dir="ltr">${escapeHtml(order.customer_phone || '')}</strong>${secondaryPhone ? ` / <strong dir="ltr">${escapeHtml(secondaryPhone)}</strong>` : ''}</div>
              <div><span class="lbl">العنوان:</span> ${escapeHtml(addressParts)}</div>
              ${landmarkLine ? `<div class="notes">${escapeHtml(landmarkLine)}</div>` : ''}
            </div>
            <div class="collect-box ${isPrepaid ? 'paid' : 'cod'}">
              <div class="collect-label">${isPrepaid ? 'حالة الدفع: مدفوع مسبقاً' : isDeposit ? 'المتبقي المطلوب تحصيله عند الاستلام' : 'المبلغ المطلوب تحصيله عند الاستلام'}</div>
              <div class="collect-val">${isPrepaid ? '0 ج.م (مدفوع)' : `${remainingCollect.toLocaleString('en-US')} ج.م`}</div>
              <div class="collect-method">${escapeHtml(methodLabel)}${isDeposit ? ` · عربون: ${depositPaid.toLocaleString('en-US')} ج.م` : ''}</div>
            </div>
          </section>`
        : `<section class="waybill">
            <div class="cust-main">
              <div>العميل: <strong>${escapeHtml(order.customer_name)}</strong> — <strong dir="ltr">${escapeHtml(order.customer_phone)}</strong></div>
              <div>العنوان: ${escapeHtml(addressParts)}</div>
              <div>س.ت: <strong dir="ltr">${escapeHtml(cr)}</strong> | ضريبي: <strong dir="ltr">${escapeHtml(tax)}</strong></div>
            </div>
          </section>`
    }
    <section class="items-sec">
      <table>
        <thead><tr><th>#</th><th>المنتج (${totalPieces} قطعة)</th><th>ك</th>${cfg.show_prices && !isWaybillOnly ? '<th>الإجمالي</th>' : ''}</tr></thead>
        <tbody>${itemRows}</tbody>
      </table>
    </section>
    ${
      cfg.show_prices && !isWaybillOnly
        ? `<section class="totals-sec">
            <div class="t-row"><span>المجموع الفرعي:</span><span>${subtotal.toLocaleString('en-US')} ج.م</span></div>
            ${discount > 0 ? `<div class="t-row"><span>الخصم ${order.coupon_code ? `(${escapeHtml(order.coupon_code)})` : ''}:</span><span>-${discount.toLocaleString('en-US')} ج.م</span></div>` : ''}
            ${vatRate > 0 ? `<div class="t-row"><span>ض.ق.م (${vatRate}% مدمجة):</span><span>${vatAmount.toLocaleString('en-US')} ج.م</span></div>` : ''}
            <div class="t-row"><span>الشحن والتوصيل:</span><span>${shippingFee === 0 ? 'مجاني' : `${shippingFee.toLocaleString('en-US')} ج.م`}</span></div>
            <div class="t-row grand"><span>الإجمالي النهائي:</span><span>${total.toLocaleString('en-US')} ج.م</span></div>
            ${isDeposit ? `<div class="t-row"><span>عربون مبدئي:</span><span>-${depositPaid.toLocaleString('en-US')} ج.م</span></div><div class="t-row"><strong>المتبقي عند الاستلام:</strong><strong>${remainingCollect.toLocaleString('en-US')} ج.م</strong></div>` : ''}
          </section>`
        : ''
    }
    <footer class="foot">
      <div class="foot-text">
        <div><strong>${escapeHtml(sellerAddress)}</strong></div>
        <div>${escapeHtml(cfg.footer_note)}</div>
      </div>
      ${qrUri ? `<img class="qr" src="${escapeHtml(qrUri)}" alt="QR" />` : ''}
    </footer>
  </div>`;

  const pagesHtml = Array.from({ length: cfg.copies }, () => `<div class="print-page">${pageBody}</div>`).join('');
  return `<!doctype html>
<html lang="ar" dir="rtl"><head><meta charset="utf-8" />
<style>
  @page { size: ${cfg.paper_width_mm}mm ${cfg.paper_height_mm}mm; margin: ${cfg.margin_mm}mm; }
  * { box-sizing: border-box; font-family: 'Cairo', 'Segoe UI', Tahoma, sans-serif; -webkit-print-color-adjust: exact; print-color-adjust: exact; }
  html, body { margin: 0; padding: 0; color: #000; background: #fff; font-size: ${baseFontPx.toFixed(2)}px; line-height: 1.35; }
  .print-page { width: ${printableWidthMm}mm; margin: 0 auto; page-break-after: always; break-after: page; }
  .print-page:last-child { page-break-after: auto; break-after: auto; }
  .sheet { border: 1.5px solid #0f172a; border-radius: 6px; padding: ${isNarrow ? '5px' : '9px'}; background: #fff; }
  .head { display: flex; justify-content: space-between; align-items: center; gap: 6px; border-bottom: 2px solid #0f172a; padding-bottom: 6px; margin-bottom: 6px; }
  .brand-wrap { display: flex; align-items: center; gap: 5px; min-width: 0; flex: 1; }
  .brand-txt { min-width: 0; }
  .logo-box { width: ${isNarrow ? '28px' : '32px'}; height: ${isNarrow ? '28px' : '32px'}; border-radius: 6px; background: #0f172a; padding: 3px; display: flex; align-items: center; justify-content: center; flex-shrink: 0; }
  .logo-box img { width: 100%; height: 100%; object-fit: contain; }
  .brand-title { font-weight: 900; font-size: 1.12em; letter-spacing: 0.06em; }
  .brand-sub, .brand-contact { font-size: 0.78em; }
  .order-badge { text-align: left; flex-shrink: 0; }
  .ord-label { font-size: 0.72em; font-weight: 800; background: #f59e0b; color: #000; padding: 1px 6px; border-radius: 4px; display: inline-block; }
  .ord-num { font-weight: 900; font-size: 1.15em; font-family: monospace; }
  .ord-inv, .ord-date { font-size: 0.72em; color: #334155; }
  .waybill { border: 1px solid #cbd5e1; border-radius: 5px; padding: 5px; background: #f8fafc; margin-bottom: 6px; }
  .dest-row { display: flex; flex-wrap: wrap; justify-content: space-between; align-items: center; gap: 4px; margin-bottom: 4px; }
  .dest-pill { background: #0f172a; color: #fff; font-weight: 900; padding: 2px 7px; border-radius: 4px; display: inline-block; }
  .courier-pill { font-size: 0.75em; font-weight: 800; border: 1px solid #0f172a; padding: 1px 5px; border-radius: 4px; }
  .cust-main { font-size: 0.9em; line-height: 1.4; word-break: break-word; }
  .cust-main .lbl { color: #475569; font-weight: 700; }
  .notes { margin-top: 3px; padding: 3px 5px; border-right: 2px solid #f59e0b; background: #fffbeb; font-size: 0.85em; font-weight: 700; }
  .collect-box { margin-top: 5px; padding: 4px 6px; border-radius: 4px; border: 1.5px solid #0f172a; display: flex; justify-content: space-between; align-items: center; flex-wrap: wrap; gap: 3px; }
  .collect-box.cod { background: #fef3c7; } .collect-box.paid { background: #ecfdf5; }
  .collect-label { font-size: 0.78em; font-weight: 800; } .collect-val { font-size: 1.15em; font-weight: 900; } .collect-method { font-size: 0.72em; width: 100%; }
  table { width: 100%; border-collapse: collapse; font-size: 0.88em; margin-bottom: 6px; }
  th, td { border-bottom: 1px dashed #cbd5e1; padding: 3.5px 3px; text-align: right; vertical-align: top; }
  th { background: #e2e8f0; font-weight: 900; border-bottom: 1.5px solid #0f172a; }
  .c-idx { width: 16px; font-family: monospace; } .c-qty { width: 24px; text-align: center !important; font-weight: 900; }
  .c-price { width: 56px; text-align: left !important; font-weight: 800; white-space: nowrap; }
  .p-title { font-weight: 800; } .p-sub { font-size: 0.8em; color: #475569; }
  .totals-sec { border-top: 1.5px solid #0f172a; padding-top: 4px; margin-bottom: 6px; font-size: 0.88em; }
  .t-row { display: flex; justify-content: space-between; padding: 1.5px 0; }
  .t-row.grand { border-top: 1.5px solid #0f172a; margin-top: 2px; padding-top: 3px; font-size: 1.12em; font-weight: 900; }
  .foot { border-top: 1px solid #cbd5e1; padding-top: 5px; display: flex; justify-content: space-between; align-items: center; gap: 6px; }
  .foot-text { font-size: 0.74em; color: #334155; }
  .qr { width: 46px; height: 46px; border: 1px solid #0f172a; padding: 2px; background: #fff; flex-shrink: 0; }
  ${
    isNarrow
      ? `
  /* High-contrast monochrome thermal roll optimization (72mm / 80mm / 58mm) */
  .sheet { border: 1.5px solid #000; border-radius: 4px; padding: 5px; }
  .head { border-bottom: 2px solid #000; gap: 4px; }
  .brand-sub, .brand-contact, .ord-inv, .ord-date, .cust-main .lbl, .p-sub, .collect-method, .foot-text { color: #000 !important; }
  .ord-label { background: #000; color: #fff; border: 1px solid #000; }
  .waybill { background: #fff; border: 1.5px solid #000; }
  .dest-pill { background: #000; color: #fff; }
  .notes { background: #fff; border: 1px dashed #000; border-right: 3px solid #000; }
  .collect-box, .collect-box.cod, .collect-box.paid { background: #fff; border: 2px solid #000; }
  th { background: #fff; color: #000; border-top: 1.5px solid #000; border-bottom: 1.5px solid #000; }
  td { border-bottom: 1px dashed #000; }
  .totals-sec, .t-row.grand { border-color: #000; }
  .foot { border-top: 1.5px solid #000; }
  .qr { border-color: #000; }
  `
      : ''
  }
</style></head><body>${pagesHtml}</body></html>`;
}

function findFirstExisting(paths) {
  return paths.find((p) => p && fs.existsSync(p)) || '';
}

function findBrowserExecutable() {
  const pf = process.env['ProgramFiles'] || 'C:\\Program Files';
  const pf86 = process.env['ProgramFiles(x86)'] || 'C:\\Program Files (x86)';
  const localApp = process.env['LOCALAPPDATA'] || '';
  return findFirstExisting([
    path.join(pf86, 'Microsoft', 'Edge', 'Application', 'msedge.exe'),
    path.join(pf, 'Microsoft', 'Edge', 'Application', 'msedge.exe'),
    path.join(pf, 'Google', 'Chrome', 'Application', 'chrome.exe'),
    path.join(pf86, 'Google', 'Chrome', 'Application', 'chrome.exe'),
    path.join(localApp, 'Google', 'Chrome', 'Application', 'chrome.exe'),
  ]);
}

function findSumatraPdf() {
  const pf = process.env['ProgramFiles'] || 'C:\\Program Files';
  const pf86 = process.env['ProgramFiles(x86)'] || 'C:\\Program Files (x86)';
  const localApp = process.env['LOCALAPPDATA'] || '';
  return findFirstExisting([
    path.join(localApp, 'SumatraPDF', 'SumatraPDF.exe'),
    path.join(pf, 'SumatraPDF', 'SumatraPDF.exe'),
    path.join(pf86, 'SumatraPDF', 'SumatraPDF.exe'),
  ]);
}

function listWindowsPrinters() {
  try {
    const res = spawnSync(
      'powershell.exe',
      ['-NoProfile', '-Command', 'Get-Printer | Select-Object Name, PortName, PrinterStatus | ConvertTo-Json -Compress'],
      { encoding: 'utf8', timeout: 8000 }
    );
    if (res.status !== 0 || !res.stdout?.trim()) return [];
    const parsed = JSON.parse(res.stdout.trim());
    return Array.isArray(parsed) ? parsed : [parsed];
  } catch {
    return [];
  }
}

const syncedPrinterSizeCache = new Map();

function syncWindowsPrinterMediaSize(printerName, widthMm, heightMm) {
  if (!printerName) return;
  const key = `${printerName}:${widthMm}x${heightMm}`;
  if (syncedPrinterSizeCache.get(printerName) === key) return;

  const psScript = `
$pName = $env:JOE_TARGET_PRINTER
$wTarget = [double]$env:JOE_TARGET_W_MM
$hTarget = [double]$env:JOE_TARGET_H_MM
$cfg = Get-PrintConfiguration -PrinterName $pName -ErrorAction SilentlyContinue
if (-not $cfg -or -not $cfg.PrintCapabilitiesXML -or -not $cfg.PrintTicketXML) { exit 0 }
[xml]$caps = $cfg.PrintCapabilitiesXML
$ns = New-Object System.Xml.XmlNamespaceManager($caps.NameTable)
$ns.AddNamespace('psf','http://schemas.microsoft.com/windows/2003/08/printing/printschemaframework')
$ns.AddNamespace('psk','http://schemas.microsoft.com/windows/2003/08/printing/printschemakeywords')
$bestOpt = $null
$bestScore = 9999999
foreach ($opt in $caps.SelectNodes("//psf:Feature[@name='psk:PageMediaSize']/psf:Option", $ns)) {
  $wVal = $opt.SelectSingleNode(".//psf:ScoredProperty[@name='psk:MediaSizeWidth']/psf:Value", $ns)
  $hVal = $opt.SelectSingleNode(".//psf:ScoredProperty[@name='psk:MediaSizeHeight']/psf:Value", $ns)
  if (-not $wVal -or -not $hVal) { continue }
  $wMm = [double]$wVal.InnerText / 1000.0
  $hMm = [double]$hVal.InnerText / 1000.0
  if ($wMm + 1.0 -lt $wTarget -or $hMm + 1.0 -lt $hTarget) { continue }
  $score = [Math]::Abs($wMm - $wTarget) * 10 + [Math]::Abs($hMm - $hTarget)
  if ($score -lt $bestScore) {
    $bestScore = $score
    $bestOpt = @{ name = $opt.GetAttribute('name'); w = $wVal.InnerText; h = $hVal.InnerText }
  }
}
if (-not $bestOpt) { exit 0 }
[xml]$pt = $cfg.PrintTicketXML
$ns2 = New-Object System.Xml.XmlNamespaceManager($pt.NameTable)
$ns2.AddNamespace('psf','http://schemas.microsoft.com/windows/2003/08/printing/printschemaframework')
$ns2.AddNamespace('psk','http://schemas.microsoft.com/windows/2003/08/printing/printschemakeywords')
$curOpt = $pt.SelectSingleNode("//psf:Feature[@name='psk:PageMediaSize']/psf:Option", $ns2)
if (-not $curOpt) { exit 0 }
$curW = $curOpt.SelectSingleNode(".//psf:ScoredProperty[@name='psk:MediaSizeWidth']/psf:Value", $ns2)
$curH = $curOpt.SelectSingleNode(".//psf:ScoredProperty[@name='psk:MediaSizeHeight']/psf:Value", $ns2)
if ($curOpt.GetAttribute('name') -eq $bestOpt.name -and $curW.InnerText -eq $bestOpt.w -and $curH.InnerText -eq $bestOpt.h) { exit 0 }
$curOpt.SetAttribute('name', $bestOpt.name)
if ($curW) { $curW.InnerText = $bestOpt.w }
if ($curH) { $curH.InnerText = $bestOpt.h }
Set-PrintConfiguration -PrinterName $pName -PrintTicketXml $pt.OuterXml -ErrorAction Stop
Write-Output ("Synced " + $pName + " -> " + $bestOpt.name + " (" + ([double]$bestOpt.w/1000) + "x" + ([double]$bestOpt.h/1000) + "mm)")
`;
  try {
    const res = spawnSync('powershell.exe', ['-NoProfile', '-Command', psScript], {
      env: {
        ...process.env,
        JOE_TARGET_PRINTER: printerName,
        JOE_TARGET_W_MM: String(widthMm),
        JOE_TARGET_H_MM: String(heightMm),
      },
      encoding: 'utf8',
      timeout: 8000,
    });
    if (res.status === 0) {
      syncedPrinterSizeCache.set(printerName, key);
      if (res.stdout?.trim()) console.log(`[PrintTicket] ${res.stdout.trim()}`);
    }
  } catch {}
}

function renderHtmlToPdf(browser, tmpDir, html, pdfPath) {
  const htmlPath = path.join(tmpDir, 'order.html');
  const profileDir = path.join(tmpDir, 'edge-profile');
  fs.writeFileSync(htmlPath, html, 'utf8');
  execFileSync(
    browser,
    [
      '--headless=new',
      '--disable-gpu',
      '--no-sandbox',
      `--user-data-dir=${profileDir}`,
      '--no-pdf-header-footer',
      `--print-to-pdf=${pdfPath}`,
      `file:///${htmlPath.replace(/\\/g, '/')}`,
    ],
    { stdio: 'ignore', timeout: 25000 }
  );
  const rawPdf = fs.readFileSync(pdfPath, 'latin1');
  return (rawPdf.match(/\/Type\s*\/Page\b/g) || []).length || 1;
}

function printOrderSilentlyOnWindows(order, settings, logoDataUri, printerName) {
  const browser = findBrowserExecutable();
  if (!browser) {
    throw new Error('لم يتم العثور على Microsoft Edge أو Google Chrome لتحويل الفاتورة للطباعة.');
  }

  const tmpDir = fs.mkdtempSync(path.join(os.tmpdir(), 'joe-print-'));
  const pdfPath = path.join(tmpDir, 'order.pdf');
  const baseCfg = resolvePrintConfig(settings);
  let targetHeight = baseCfg.paper_height_mm;
  let html = buildPrintableHtml(order, settings, logoDataUri);
  let pages = renderHtmlToPdf(browser, tmpDir, html, pdfPath);

  // If printing a single thermal receipt copy and content spilled past 1 page, auto-expand height to fit cleanly on 1 continuous sheet
  if (baseCfg.paper_width_mm <= 85 && baseCfg.copies === 1 && pages > 1) {
    for (const candidateH of [180, 210, 250, 300, 360]) {
      if (candidateH <= targetHeight) continue;
      targetHeight = candidateH;
      html = buildPrintableHtml(order, settings, logoDataUri, { overrideHeightMm: targetHeight });
      pages = renderHtmlToPdf(browser, tmpDir, html, pdfPath);
      if (pages === 1) break;
    }
  }

  if (printerName) {
    syncWindowsPrinterMediaSize(printerName, baseCfg.paper_width_mm, targetHeight);
  }

  const sumatra = findSumatraPdf();
  if (sumatra) {
    const printSettings = baseCfg.paper_width_mm <= 105 ? 'noscale' : 'shrink';
    const args = printerName
      ? ['-print-to', printerName, '-print-settings', printSettings, '-silent', pdfPath]
      : ['-print-to-default', '-print-settings', printSettings, '-silent', pdfPath];
    execFileSync(sumatra, args, { stdio: 'ignore', timeout: 25000 });
  } else {
    const escapedPdf = pdfPath.replace(/'/g, "''");
    const cmd = printerName
      ? `Start-Process -FilePath '${escapedPdf}' -Verb PrintTo -ArgumentList '"${printerName.replace(/"/g, '')}"' -WindowStyle Hidden`
      : `Start-Process -FilePath '${escapedPdf}' -Verb Print -WindowStyle Hidden`;
    const res = spawnSync('powershell.exe', ['-NoProfile', '-Command', cmd], { timeout: 20000 });
    if (res.status !== 0) {
      throw new Error('تعذر إرسال الملف للطابعة. ثبّت SumatraPDF على لابتوب الفرع لضمان طباعة صامتة 100% لأي طابعة حرارية.');
    }
  }

  const cleanupTimer = setTimeout(() => {
    try { fs.rmSync(tmpDir, { recursive: true, force: true }); } catch {}
  }, 15000);
  cleanupTimer.unref?.();
}

function acquireSingleInstanceLock(replaceExisting) {
  try {
    if (fs.existsSync(PID_FILE)) {
      const oldPid = Number(fs.readFileSync(PID_FILE, 'utf8').trim());
      if (Number.isInteger(oldPid) && oldPid > 0 && oldPid !== process.pid) {
        let alive = false;
        try {
          process.kill(oldPid, 0);
          alive = true;
        } catch {}
        if (alive) {
          if (replaceExisting) {
            try { process.kill(oldPid); } catch {}
          } else {
            console.error(`Another branch_print_agent instance is already running (PID ${oldPid}). Pass --replace to restart it.`);
            process.exit(0);
          }
        }
      }
    }
    fs.writeFileSync(PID_FILE, String(process.pid), 'utf8');
    const cleanup = () => {
      try {
        if (fs.existsSync(PID_FILE) && Number(fs.readFileSync(PID_FILE, 'utf8').trim()) === process.pid) {
          fs.unlinkSync(PID_FILE);
        }
      } catch {}
    };
    process.on('exit', cleanup);
    process.on('SIGINT', () => { cleanup(); process.exit(0); });
    process.on('SIGTERM', () => { cleanup(); process.exit(0); });
  } catch {}
}

async function loadOrPromptConfig() {
  const envPushUrl = (process.env.JOE_PUSH_URL || process.env.UPSTASH_REDIS_REST_URL || process.env.KV_REST_API_URL || '').trim().replace(/\/+$/, '');
  const envPushToken = (
    process.env.JOE_PUSH_TOKEN ||
    process.env.UPSTASH_REDIS_REST_READONLY_TOKEN ||
    process.env.KV_REST_API_READ_ONLY_TOKEN ||
    process.env.UPSTASH_REDIS_REST_TOKEN ||
    process.env.KV_REST_API_TOKEN ||
    ''
  ).trim();
  const fromEnv = {
    storeUrl: process.env.JOE_STORE_URL?.trim() || '',
    token: process.env.JOE_PRINT_TOKEN?.trim() || '',
    printerName: process.env.JOE_PRINTER_NAME?.trim() || '',
    pollMs: Number(process.env.JOE_POLL_MS || 15000),
    pushUrl: envPushUrl || undefined,
    pushToken: envPushToken || undefined,
    pushChannel: (process.env.JOE_PUSH_CHANNEL || '').trim() || undefined,
    pushDirtyKey: (process.env.JOE_PUSH_DIRTY_KEY || '').trim() || undefined,
    pushMode: (process.env.JOE_PUSH_MODE || '').trim() || undefined,
  };
  if (fromEnv.storeUrl && fromEnv.token) return fromEnv;

  if (fs.existsSync(CONFIG_PATH)) {
    try {
      const saved = JSON.parse(fs.readFileSync(CONFIG_PATH, 'utf8'));
      if (saved?.storeUrl && saved?.token) {
        return {
          ...saved,
          pollMs: saved.pollMs || 15000,
          pushUrl: saved.pushUrl || fromEnv.pushUrl,
          pushToken: saved.pushToken || fromEnv.pushToken,
          pushChannel: saved.pushChannel || fromEnv.pushChannel,
          pushDirtyKey: saved.pushDirtyKey || fromEnv.pushDirtyKey,
          pushMode: saved.pushMode || fromEnv.pushMode,
        };
      }
    } catch {}
  }

  const rl = readline.createInterface({ input: process.stdin, output: process.stdout });
  console.log('\n=== إعداد محطة الطباعة التلقائية للفرع — JOE STORE ===');
  const storeUrl = (await rl.question('1) رابط الموقع (مثال https://www.joestore-eg.com): ')).trim().replace(/\/+$/, '');
  const token = (await rl.question('2) رمز محطة الطباعة من لوحة التحكم (Settings -> Print Token): ')).trim();
  const printerName = (await rl.question('3) اسم الطابعة في ويندوز (اتركه فارغاً لاستخدام الافتراضية): ')).trim();
  rl.close();

  const cfg = { storeUrl, token, printerName, pollMs: 15000 };
  fs.writeFileSync(CONFIG_PATH, JSON.stringify(cfg, null, 2), 'utf8');
  console.log(`تم حفظ الإعدادات في ${CONFIG_PATH}\n`);
  return cfg;
}

async function callStore(storeUrl, token, method, args) {
  const res = await fetch(`${storeUrl.replace(/\/+$/, '')}/api/store`, {
    method: 'POST',
    headers: {
      'Content-Type': 'application/json',
      'User-Agent': 'JOE-Store-Branch-Print-Agent/1.1',
      'x-print-token': token,
    },
    body: JSON.stringify({ method, args }),
  });
  const json = await res.json().catch(() => ({}));
  if (!res.ok) throw new Error(json?.error || `HTTP ${res.status}`);
  return json.result;
}

function normalizePushTarget(src) {
  if (!src || !src.url) return null;
  const token = String(src.token || '').trim();
  return {
    mode: src.mode || (token ? 'upstash_sse' : 'sse'),
    url: String(src.url).trim().replace(/\/+$/, ''),
    token,
    channel: String(src.channel || 'joe:print_orders').trim(),
    dirtyKey: String(src.dirtyKey || 'joe:print_dirty').trim(),
  };
}

function resolvePushConfig(cfg, serverPush) {
  return (
    normalizePushTarget(serverPush) ||
    normalizePushTarget(
      cfg?.pushUrl
        ? {
            mode: cfg.pushMode,
            url: cfg.pushUrl,
            token: cfg.pushToken,
            channel: cfg.pushChannel,
            dirtyKey: cfg.pushDirtyKey,
          }
        : null
    )
  );
}

async function checkUpstashDirtyKey(push) {
  if (!push || push.mode !== 'upstash_sse' || !push.url || !push.token || !push.dirtyKey) {
    return false;
  }
  const controller = new AbortController();
  const timer = setTimeout(() => controller.abort(), 5000);
  try {
    const res = await fetch(`${push.url}/get/${encodeURIComponent(push.dirtyKey)}`, {
      method: 'GET',
      signal: controller.signal,
      headers: { Authorization: `Bearer ${push.token}` },
    });
    if (!res.ok) return true;
    const json = await res.json().catch(() => null);
    return json?.result !== null && json?.result !== undefined;
  } catch {
    return true;
  } finally {
    clearTimeout(timer);
  }
}

async function drainPendingPrintOrders(cfg, logoDataUri, state) {
  if (state.draining) {
    state.rerunRequested = true;
    return;
  }
  state.draining = true;
  try {
    let pass = 0;
    do {
      state.rerunRequested = false;
      pass += 1;
      const data = await callStore(cfg.storeUrl, cfg.token, 'getPendingPrintOrders', [10]);
      if (data?.push && data.push.url) {
        state.serverPush = data.push;
      }
      if (data?.settings && Object.keys(data.settings).length > 0) {
        state.lastSettings = { ...state.lastSettings, ...data.settings };
      }
      const settings = state.lastSettings;
      const orders = Array.isArray(data?.orders) ? data.orders : [];
      const enabled = Boolean(settings?.print_settings?.auto_print_enabled);

      let printedThisPass = 0;
      if (enabled && orders.length > 0) {
        const printer = cfg.printerName || settings?.print_settings?.printer_name || '';
        for (const order of orders) {
          if (state.printedIds.has(order.id)) continue;
          console.log(`[${new Date().toLocaleTimeString()}] Printing order #${order.order_number} -> ${printer || 'Default'}...`);
          printOrderSilentlyOnWindows(order, settings, logoDataUri, printer);
          state.printedIds.add(order.id);
          printedThisPass += 1;
          await callStore(cfg.storeUrl, cfg.token, 'markOrderPrinted', [order.id, 'printed']);
          console.log(`[${new Date().toLocaleTimeString()}] Printed & marked #${order.order_number}`);
        }
      }
      if (!enabled || printedThisPass === 0) {
        if (!state.rerunRequested) break;
      }
    } while (pass < 5);
  } finally {
    state.draining = false;
  }
}

async function waitForPushSignal(push, onSignal) {
  const controller = new AbortController();
  const IDLE_WATCHDOG_MS = 180_000;
  let watchdogReason = '';
  let idleTimer;
  const bumpWatchdog = () => {
    clearTimeout(idleTimer);
    idleTimer = setTimeout(() => {
      watchdogReason = 'idle_watchdog';
      controller.abort();
    }, IDLE_WATCHDOG_MS);
  };
  bumpWatchdog();

  try {
    const isUpstash = push.mode === 'upstash_sse';
    const streamUrl = isUpstash
      ? `${push.url}/subscribe/${encodeURIComponent(push.channel)}`
      : push.url;
    const headers = { Accept: 'text/event-stream' };
    if (push.token) headers.Authorization = `Bearer ${push.token}`;

    const res = await fetch(streamUrl, {
      method: isUpstash ? 'POST' : 'GET',
      headers,
      signal: controller.signal,
    });
    if (!res.ok || !res.body) {
      throw new Error(`Push SSE HTTP ${res.status}`);
    }

    const reader = res.body.getReader();
    const decoder = new TextDecoder();
    let buffer = '';
    while (true) {
      const { value, done } = await reader.read();
      if (done) break;
      bumpWatchdog();
      buffer += decoder.decode(value, { stream: true });
      const lines = buffer.split(/\r?\n/);
      buffer = lines.pop() ?? '';
      for (const line of lines) {
        const trimmed = line.trim();
        if (!trimmed || trimmed.startsWith(':') || trimmed.startsWith('event:')) continue;
        if (trimmed.startsWith('data:')) {
          const payload = trimmed.slice(5).trim();
          if (!payload || payload.startsWith('subscribe,')) continue;
          await onSignal();
        }
      }
    }
    return { reason: 'eof' };
  } catch (err) {
    if (watchdogReason === 'idle_watchdog') {
      return { reason: 'idle_watchdog' };
    }
    throw err;
  } finally {
    clearTimeout(idleTimer);
  }
}

async function main() {
  const isTest = process.argv.includes('--test');
  const replaceExisting = process.argv.includes('--replace');
  if (!isTest) acquireSingleInstanceLock(replaceExisting);

  const cfg = await loadOrPromptConfig();
  if (!cfg.storeUrl || !cfg.token) {
    console.error('يجب إدخال رابط الموقع ورمز محطة الطباعة.');
    process.exit(1);
  }

  const printers = listWindowsPrinters();
  const logoDataUri = await resolveLogoDataUri(cfg.storeUrl);
  console.log(`\nJOE STORE Branch Auto-Print Station started.`);
  console.log(`Server: ${cfg.storeUrl}`);
  console.log(`Silent PDF Engine: ${findSumatraPdf() ? 'SumatraPDF (noscale 1:1)' : 'Windows Print Verb'}`);
  if (printers.length) {
    console.log(`Windows Printers: ${printers.map((p) => `${p.Name} [${p.PortName}]`).join(', ')}`);
  }

  if (isTest) {
    const data = await callStore(cfg.storeUrl, cfg.token, 'getPendingPrintOrders', [1]);
    let settings = data?.settings || {};
    if (!settings.store_name) {
      try {
        const pubRes = await fetch(`${cfg.storeUrl.replace(/\/+$/, '')}/api/store?method=getStoreSettings`);
        const pubJson = await pubRes.json().catch(() => null);
        if (pubJson?.result) settings = { ...pubJson.result, ...settings };
      } catch {}
    }
    const sample = {
      order_number: 'JOE-TEST-PRINT',
      invoice_number: 'INV-JOE-TEST',
      customer_name: 'اختبار طابعة الفرع',
      customer_phone: settings.store_phone || '01554826209',
      governorate: 'الدقهلية',
      city: 'المنصورة',
      address_details: 'شارع الإمام محمد عبده - ناصية آمون',
      payment_method: 'cod',
      payment_status: 'unpaid',
      subtotal: 1000,
      discount: 0,
      shipping_fee: 0,
      total: 1000,
      items: [{ product: { name_ar: 'تيست طباعة JOE STORE', price: 1000, sku: 'TEST-1' }, quantity: 1 }],
      created_at: new Date().toISOString(),
    };
    const printer = cfg.printerName || settings?.print_settings?.printer_name || '';
    printOrderSilentlyOnWindows(sample, settings, logoDataUri, printer);
    console.log(`تم إرسال صفحة التجربة للطابعة بنجاح! (${printer || 'Default'})`);
    return;
  }

  const state = {
    printedIds: new Set(),
    lastSettings: {},
    serverPush: null,
    draining: false,
    rerunRequested: false,
  };

  try {
    await drainPendingPrintOrders(cfg, logoDataUri, state);
  } catch (err) {
    console.error(`[${new Date().toLocaleTimeString()}] Initial print sync warning:`, err.message || err);
  }

  let pushAnnounced = '';
  let pushFailures = 0;

  while (true) {
    const push = resolvePushConfig(cfg, state.serverPush);
    if (push) {
      const signature = `${push.mode}:${push.url}:${push.channel}`;
      if (pushAnnounced !== signature) {
        pushAnnounced = signature;
        console.log(`Push Trigger Active (${push.mode} -> "${push.channel}"): zero idle Neon/Vercel polling.`);
      }
      try {
        if (push.mode === 'upstash_sse' && push.dirtyKey) {
          const dirty = await checkUpstashDirtyKey(push);
          if (dirty) {
            await drainPendingPrintOrders(cfg, logoDataUri, state);
          }
        }
        const result = await waitForPushSignal(push, () => drainPendingPrintOrders(cfg, logoDataUri, state));
        pushFailures = 0;
        if (result?.reason !== 'idle_watchdog') {
          await new Promise((r) => setTimeout(r, 2000));
        }
      } catch (err) {
        pushFailures += 1;
        const backoffMs = Math.min(30_000, 3000 * pushFailures);
        console.error(`[${new Date().toLocaleTimeString()}] Push stream warning:`, err.message || err);
        await new Promise((r) => setTimeout(r, backoffMs));
      }
      continue;
    }

    await new Promise((r) => setTimeout(r, Math.max(4000, cfg.pollMs || 15000)));
    try {
      await drainPendingPrintOrders(cfg, logoDataUri, state);
    } catch (err) {
      console.error(`[${new Date().toLocaleTimeString()}] Print loop warning:`, err.message || err);
    }
  }
}

main().catch((err) => {
  console.error('Fatal print agent error:', err);
  process.exit(1);
});
