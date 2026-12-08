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

const PAPER_PRESETS = {
  label_100x150: { widthMm: 100, heightMm: 150, marginMm: 3 },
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

function resolvePrintConfig(settings) {
  const raw = settings?.print_settings || {};
  const presetKey = raw.paper_preset && PAPER_PRESETS[raw.paper_preset] ? raw.paper_preset : 'label_100x150';
  const preset = PAPER_PRESETS[presetKey];
  return {
    auto_print_enabled: Boolean(raw.auto_print_enabled),
    paper_preset: presetKey,
    paper_width_mm: clampNum(raw.paper_width_mm, 40, 260, preset.widthMm),
    paper_height_mm: clampNum(raw.paper_height_mm, 40, 420, preset.heightMm),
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
    const res = await fetch(`${storeUrl.replace(/\/+$/, '')}/logo.png`);
    if (res.ok) {
      const buf = Buffer.from(await res.arrayBuffer());
      return `data:image/png;base64,${buf.toString('base64')}`;
    }
  } catch {}
  return '';
}

function buildPrintableHtml(order, settings, logoDataUri) {
  const cfg = resolvePrintConfig(settings);
  const sellerName = settings?.store_name_ar || 'جو ستور - JOE STORE';
  const sellerAddress = settings?.store_address_ar || 'المنصورة، الدقهلية، مصر';
  const sellerPhone = settings?.store_phone || '01554826209';
  const cr = String(settings?.commercial_register || '').trim() || 'قيد التحديث';
  const tax = String(settings?.tax_id || '').trim() || 'قيد التحديث';

  const subtotal = Number(order.subtotal || 0);
  const discount = Number(order.discount || 0);
  const shippingFee = Number(order.shipping_fee || 0);
  const total = Number(order.total || Math.max(0, subtotal - discount + shippingFee));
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
    ? tryQrDataUri(`STORE:${sellerName}|INV:${invoiceNumber}|ORD:${order.order_number}|TOTAL:${total.toFixed(2)} EGP|DATE:${issuedIso}`)
    : '';

  const isNarrow = cfg.paper_width_mm <= 85;
  const isWaybillOnly = cfg.template_mode === 'waybill';
  const isInvoiceOnly = cfg.template_mode === 'invoice';
  const printableWidthMm = Math.max(36, cfg.paper_width_mm - cfg.margin_mm * 2);
  const baseFontPx = (isNarrow ? 9.5 : cfg.paper_width_mm <= 120 ? 10.5 : 12.5) * cfg.font_scale;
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
        <div>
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
            <div class="dest-row"><span class="dest-pill">${escapeHtml([order.governorate, order.city].filter(Boolean).join(' — ') || 'مصر')}</span></div>
            <div class="cust-main">
              <div><strong>${escapeHtml(order.customer_name || 'عميل')}</strong></div>
              <div>الهاتف: <strong dir="ltr">${escapeHtml(order.customer_phone || '')}</strong></div>
              <div>العنوان: ${escapeHtml(addressParts)}</div>
              ${order.notes ? `<div class="notes">${escapeHtml(order.notes)}</div>` : ''}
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
            ${discount > 0 ? `<div class="t-row"><span>الخصم:</span><span>-${discount.toLocaleString('en-US')} ج.م</span></div>` : ''}
            <div class="t-row"><span>الشحن:</span><span>${shippingFee === 0 ? 'مجاني' : `${shippingFee.toLocaleString('en-US')} ج.م`}</span></div>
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
  .print-page { width: ${printableWidthMm}mm; margin: 0 auto; page-break-after: always; }
  .print-page:last-child { page-break-after: auto; }
  .sheet { border: 1.5px solid #0f172a; border-radius: 6px; padding: ${isNarrow ? '6px' : '9px'}; }
  .head { display: flex; justify-content: space-between; align-items: center; gap: 6px; border-bottom: 2px solid #0f172a; padding-bottom: 6px; margin-bottom: 6px; }
  .brand-wrap { display: flex; align-items: center; gap: 6px; }
  .logo-box { width: 32px; height: 32px; border-radius: 6px; background: #0f172a; padding: 3px; display: flex; align-items: center; justify-content: center; }
  .logo-box img { width: 100%; height: 100%; object-fit: contain; }
  .brand-title { font-weight: 900; font-size: 1.15em; letter-spacing: 0.08em; }
  .brand-sub, .brand-contact { font-size: 0.78em; }
  .order-badge { text-align: left; }
  .ord-label { font-size: 0.72em; font-weight: 800; background: #f59e0b; color: #000; padding: 1px 6px; border-radius: 4px; display: inline-block; }
  .ord-num { font-weight: 900; font-size: 1.15em; font-family: monospace; }
  .ord-inv, .ord-date { font-size: 0.72em; color: #334155; }
  .waybill { border: 1px solid #cbd5e1; border-radius: 5px; padding: 6px; background: #f8fafc; margin-bottom: 6px; }
  .dest-pill { background: #0f172a; color: #fff; font-weight: 900; padding: 2px 7px; border-radius: 4px; display: inline-block; margin-bottom: 4px; }
  .cust-main { font-size: 0.9em; line-height: 1.4; }
  .notes { margin-top: 3px; padding: 3px 5px; border-right: 2px solid #f59e0b; background: #fffbeb; font-size: 0.85em; }
  .collect-box { margin-top: 5px; padding: 4px 6px; border-radius: 4px; border: 1.5px solid #0f172a; display: flex; justify-content: space-between; align-items: center; flex-wrap: wrap; }
  .collect-box.cod { background: #fef3c7; } .collect-box.paid { background: #ecfdf5; }
  .collect-label { font-size: 0.78em; font-weight: 800; } .collect-val { font-size: 1.15em; font-weight: 900; } .collect-method { font-size: 0.72em; width: 100%; }
  table { width: 100%; border-collapse: collapse; font-size: 0.88em; margin-bottom: 6px; }
  th, td { border-bottom: 1px dashed #cbd5e1; padding: 4px; text-align: right; }
  th { background: #e2e8f0; font-weight: 900; border-bottom: 1.5px solid #0f172a; }
  .c-idx { width: 18px; font-family: monospace; } .c-qty { width: 28px; text-align: center !important; font-weight: 900; }
  .c-price { width: 64px; text-align: left !important; font-weight: 800; white-space: nowrap; }
  .p-title { font-weight: 800; } .p-sub { font-size: 0.8em; color: #475569; }
  .totals-sec { border-top: 1.5px solid #0f172a; padding-top: 4px; margin-bottom: 6px; font-size: 0.88em; }
  .t-row { display: flex; justify-content: space-between; padding: 1.5px 0; }
  .t-row.grand { border-top: 1.5px solid #0f172a; margin-top: 2px; padding-top: 3px; font-size: 1.12em; font-weight: 900; }
  .foot { border-top: 1px solid #cbd5e1; padding-top: 5px; display: flex; justify-content: space-between; align-items: center; gap: 6px; }
  .foot-text { font-size: 0.74em; color: #334155; }
  .qr { width: 48px; height: 48px; border: 1px solid #0f172a; padding: 2px; background: #fff; }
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

function printHtmlSilentlyOnWindows(html, printerName) {
  const tmpDir = fs.mkdtempSync(path.join(os.tmpdir(), 'joe-print-'));
  const htmlPath = path.join(tmpDir, 'order.html');
  const pdfPath = path.join(tmpDir, 'order.pdf');
  fs.writeFileSync(htmlPath, html, 'utf8');

  const browser = findBrowserExecutable();
  if (!browser) {
    throw new Error('لم يتم العثور على Microsoft Edge أو Google Chrome لتحويل الفاتورة للطباعة.');
  }

  execFileSync(browser, [
    '--headless=new',
    '--disable-gpu',
    '--no-sandbox',
    '--no-pdf-header-footer',
    `--print-to-pdf=${pdfPath}`,
    `file:///${htmlPath.replace(/\\/g, '/')}`,
  ], { stdio: 'ignore', timeout: 25000 });

  const sumatra = findSumatraPdf();
  if (sumatra) {
    const args = printerName
      ? ['-print-to', printerName, '-silent', pdfPath]
      : ['-print-to-default', '-silent', pdfPath];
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

  setTimeout(() => {
    try { fs.rmSync(tmpDir, { recursive: true, force: true }); } catch {}
  }, 15000);
}

async function loadOrPromptConfig() {
  const fromEnv = {
    storeUrl: process.env.JOE_STORE_URL?.trim() || '',
    token: process.env.JOE_PRINT_TOKEN?.trim() || '',
    printerName: process.env.JOE_PRINTER_NAME?.trim() || '',
    pollMs: Number(process.env.JOE_POLL_MS || 4000),
  };
  if (fromEnv.storeUrl && fromEnv.token) return fromEnv;

  if (fs.existsSync(CONFIG_PATH)) {
    try {
      const saved = JSON.parse(fs.readFileSync(CONFIG_PATH, 'utf8'));
      if (saved?.storeUrl && saved?.token) return { ...saved, pollMs: saved.pollMs || 4000 };
    } catch {}
  }

  const rl = readline.createInterface({ input: process.stdin, output: process.stdout });
  console.log('\n=== إعداد محطة الطباعة التلقائية للفرع — JOE STORE ===');
  const storeUrl = (await rl.question('1) رابط الموقع (مثال https://joestore.vercel.app): ')).trim().replace(/\/+$/, '');
  const token = (await rl.question('2) رمز محطة الطباعة من لوحة التحكم (Settings -> Print Token): ')).trim();
  const printerName = (await rl.question('3) اسم الطابعة في ويندوز (اتركه فارغاً لاستخدام الافتراضية): ')).trim();
  rl.close();

  const cfg = { storeUrl, token, printerName, pollMs: 4000 };
  fs.writeFileSync(CONFIG_PATH, JSON.stringify(cfg, null, 2), 'utf8');
  console.log(`تم حفظ الإعدادات في ${CONFIG_PATH}\n`);
  return cfg;
}

async function callStore(storeUrl, token, method, args) {
  const res = await fetch(`${storeUrl.replace(/\/+$/, '')}/api/store`, {
    method: 'POST',
    headers: {
      'Content-Type': 'application/json',
      'x-print-token': token,
    },
    body: JSON.stringify({ method, args }),
  });
  const json = await res.json().catch(() => ({}));
  if (!res.ok) throw new Error(json?.error || `HTTP ${res.status}`);
  return json.result;
}

async function main() {
  const isTest = process.argv.includes('--test');
  const cfg = await loadOrPromptConfig();
  if (!cfg.storeUrl || !cfg.token) {
    console.error('يجب إدخال رابط الموقع ورمز محطة الطباعة.');
    process.exit(1);
  }

  const logoDataUri = await resolveLogoDataUri(cfg.storeUrl);
  console.log(`\nJOE STORE Branch Auto-Print Station started.`);
  console.log(`Server: ${cfg.storeUrl}`);
  console.log(`Silent PDF Engine: ${findSumatraPdf() ? 'SumatraPDF (Recommended)' : 'Windows Print Verb'}`);

  if (isTest) {
    const data = await callStore(cfg.storeUrl, cfg.token, 'getPendingPrintOrders', [1]);
    const settings = data?.settings || {};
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
    const html = buildPrintableHtml(sample, settings, logoDataUri);
    printHtmlSilentlyOnWindows(html, printer);
    console.log('تم إرسال صفحة التجربة للطابعة بنجاح!');
    return;
  }

  const printedIds = new Set();
  while (true) {
    try {
      const data = await callStore(cfg.storeUrl, cfg.token, 'getPendingPrintOrders', [10]);
      const settings = data?.settings || {};
      const orders = Array.isArray(data?.orders) ? data.orders : [];
      const enabled = Boolean(settings?.print_settings?.auto_print_enabled);

      if (enabled && orders.length > 0) {
        const printer = cfg.printerName || settings?.print_settings?.printer_name || '';
        for (const order of orders) {
          if (printedIds.has(order.id)) continue;
          console.log(`[${new Date().toLocaleTimeString()}] Printing order #${order.order_number}...`);
          const html = buildPrintableHtml(order, settings, logoDataUri);
          printHtmlSilentlyOnWindows(html, printer);
          printedIds.add(order.id);
          await callStore(cfg.storeUrl, cfg.token, 'markOrderPrinted', [order.id, 'printed']);
          console.log(`[${new Date().toLocaleTimeString()}] Printed & marked #${order.order_number}`);
        }
      }
    } catch (err) {
      console.error(`[${new Date().toLocaleTimeString()}] Print loop warning:`, err.message || err);
    }
    await new Promise((r) => setTimeout(r, Math.max(2500, cfg.pollMs || 4000)));
  }
}

main().catch((err) => {
  console.error('Fatal print agent error:', err);
  process.exit(1);
});
