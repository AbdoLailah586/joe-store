import type { Product } from '../types';
import { escapeHtml } from './storeExpansion';

const L_CODES = [
  '0001101', '0011001', '0010011', '0111101', '0100011',
  '0110001', '0101111', '0111011', '0110111', '0001011',
];
const G_CODES = [
  '0100111', '0110011', '0011011', '0100001', '0011101',
  '0111001', '0000101', '0010001', '0001001', '0010111',
];
const R_CODES = [
  '1110010', '1100110', '1101100', '1000010', '1011100',
  '1001110', '1010000', '1000100', '1001000', '1110100',
];
const PARITY = [
  'LLLLLL', 'LLGLGG', 'LLGGLG', 'LLGGGL', 'LGLLGG',
  'LGGLLG', 'LGGGLL', 'LGLGLG', 'LGLGGL', 'LGGLGL',
];

export function computeEan13CheckDigit(first12: string): string {
  const digits = String(first12 || '').replace(/\D+/g, '').slice(0, 12);
  if (digits.length !== 12) {
    throw new Error('EAN-13 requires exactly 12 digits before check digit.');
  }
  let sum = 0;
  for (let i = 0; i < 12; i++) {
    const d = Number(digits[i]);
    sum += i % 2 === 0 ? d : d * 3;
  }
  return String((10 - (sum % 10)) % 10);
}

export function isValidEan13(code: string): boolean {
  const s = String(code || '').replace(/\s+/g, '');
  if (!/^\d{13}$/.test(s)) return false;
  return computeEan13CheckDigit(s.slice(0, 12)) === s[12];
}

function stableHashDigits(seed: string): string {
  let h = 2166136261;
  for (let i = 0; i < seed.length; i++) {
    h ^= seed.charCodeAt(i);
    h = Math.imul(h, 16777619);
  }
  return String(Math.abs(h >>> 0)).padStart(10, '0').slice(-10);
}

/**
 * Generates a GS1 In-Store EAN-13 barcode (prefix '20', reserved internationally for internal store items)
 * so it NEVER collides with real factory barcodes (694..., 622..., 880..., etc.).
 */
export function generateInternalEan13(seed?: string): string {
  const body10 = seed
    ? stableHashDigits(seed)
    : String(Math.floor(Math.random() * 1e10)).padStart(10, '0');
  const first12 = `20${body10}`;
  return `${first12}${computeEan13CheckDigit(first12)}`;
}

export function getProductBarcode(product: Partial<Product>): string {
  const specs = product?.specs && typeof product.specs === 'object' ? product.specs : {};
  const fromSpec = String((specs as Record<string, any>)['الباركود الدولي'] || '').trim();
  if (fromSpec) return fromSpec;
  const fromSku = String(product?.sku || '').trim();
  if (isValidEan13(fromSku)) return fromSku;
  return '';
}

export function encodeEan13Bits(code: string): string {
  if (!isValidEan13(code)) {
    throw new Error(`Invalid EAN-13 code: ${code}`);
  }
  const first = Number(code[0]);
  const pattern = PARITY[first];
  let bits = '101';
  for (let i = 0; i < 6; i++) {
    const d = Number(code[i + 1]);
    bits += pattern[i] === 'L' ? L_CODES[d] : G_CODES[d];
  }
  bits += '01010';
  for (let i = 7; i < 13; i++) {
    const d = Number(code[i]);
    bits += R_CODES[d];
  }
  bits += '101';
  return bits;
}

export function renderEan13Svg(code: string, opts?: { height?: number; moduleWidth?: number }): string {
  const normalized = isValidEan13(code) ? code : generateInternalEan13(code);
  const bits = encodeEan13Bits(normalized);
  const mw = opts?.moduleWidth ?? 1.7;
  const h = opts?.height ?? 44;
  const quiet = 10 * mw;
  const width = bits.length * mw + quiet * 2;
  const bars: string[] = [];
  for (let i = 0; i < bits.length; i++) {
    if (bits[i] === '1') {
      const isGuard = i < 3 || (i >= 45 && i < 50) || i >= 92;
      bars.push(
        `<rect x="${(quiet + i * mw).toFixed(2)}" y="0" width="${mw.toFixed(2)}" height="${isGuard ? h + 8 : h}" fill="#000"/>`
      );
    }
  }
  return `<svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 ${width.toFixed(1)} ${h + 22}" width="100%" height="${h + 22}" role="img" aria-label="${escapeHtml(normalized)}">
    <rect x="0" y="0" width="${width.toFixed(1)}" height="${h + 22}" fill="#fff"/>
    ${bars.join('')}
    <text x="${(width / 2).toFixed(1)}" y="${h + 18}" text-anchor="middle" font-family="monospace" font-size="13" font-weight="700" fill="#000">${escapeHtml(normalized)}</text>
  </svg>`;
}

export function barcodeStickerDocument(
  products: Product[],
  storeName: string,
  layout: 'thermal_50x25' | 'a4_grid' = 'a4_grid'
): string {
  const isThermal = layout === 'thermal_50x25';
  const cards = products.map((p) => {
    const existing = getProductBarcode(p);
    const code = isValidEan13(existing) ? existing : generateInternalEan13(p.id);
    const svg = renderEan13Svg(code, { height: isThermal ? 32 : 42, moduleWidth: isThermal ? 1.3 : 1.65 });
    const title = (p.name_ar || p.name_en || p.id).slice(0, 42);
    const priceTxt = p.price > 0 ? `${p.price.toLocaleString('en-US')} ج.م` : '';
    return `<article>
      <div class="meta">${escapeHtml(storeName)}${priceTxt ? ` • <strong>${escapeHtml(priceTxt)}</strong>` : ''}</div>
      <h2>${escapeHtml(title)}</h2>
      <div class="bc">${svg}</div>
      ${!existing ? `<div class="note">باركود داخلي مولّد (20...)</div>` : ''}
    </article>`;
  }).join('');

  const pageCss = isThermal
    ? `@page{size:50mm 25mm;margin:1mm}main{display:block}article{width:48mm;height:23mm;page-break-after:always;padding:1mm;box-sizing:border-box;overflow:hidden}`
    : `@page{size:A4;margin:8mm}main{display:grid;grid-template-columns:repeat(3,1fr);gap:5mm}article{border:1px dashed #999;padding:4mm 3mm;break-inside:avoid}`;

  return `<!doctype html><html lang="ar" dir="rtl"><head><meta charset="utf-8"><title>ملصقات باركود ${escapeHtml(storeName)}</title>
  <style>
    body{font-family:Arial,sans-serif;color:#111;margin:0;background:#fff}
    .bar{padding:10px;text-align:center;background:#f1f5f9;border-bottom:1px solid #cbd5e1}
    .bar button{padding:8px 18px;font-weight:700;cursor:pointer;border-radius:8px;border:0;background:#0f172a;color:#fff}
    ${pageCss}
    article{text-align:center}
    .meta{font-size:${isThermal ? '7px' : '10px'};color:#334155}
    h2{font-size:${isThermal ? '8px' : '12px'};margin:2px 0;line-height:1.25;max-height:${isThermal ? '20px' : '32px'};overflow:hidden}
    .bc{max-width:100%;margin:0 auto}
    .note{font-size:8px;color:#b45309}
    @media print{.bar{display:none}}
  </style></head><body>
  <div class="bar"><button onclick="window.print()">طباعة ملصقات الباركود (${products.length})</button></div>
  <main>${cards}</main></body></html>`;
}
