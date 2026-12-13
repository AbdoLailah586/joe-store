import { readFileSync, mkdirSync } from 'node:fs';
import { resolve } from 'node:path';
import sharp from 'sharp';

const root = process.cwd();
const srcSvg = readFileSync(resolve(root, 'public/logo.svg'), 'utf8');
const pathMatch = srcSvg.match(/<path[^>]*\sd="([^"]+)"/i);
if (!pathMatch) {
  throw new Error('Could not extract vector path from public/logo.svg');
}
const pathData = pathMatch[1];

const outDir = resolve(root, 'public/logos');
mkdirSync(outDir, { recursive: true });

const variants = [
  {
    name: 'logo-noir-dark-mark',
    defs: `
      <linearGradient id="fillGrad" x1="0%" y1="0%" x2="100%" y2="100%">
        <stop offset="0%" stop-color="#3f3f46" />
        <stop offset="35%" stop-color="#18181b" />
        <stop offset="100%" stop-color="#09090b" />
      </linearGradient>
      <linearGradient id="strokeGrad" x1="0%" y1="0%" x2="100%" y2="100%">
        <stop offset="0%" stop-color="#a1a1aa" />
        <stop offset="50%" stop-color="#27272a" />
        <stop offset="100%" stop-color="#09090b" />
      </linearGradient>
      <filter id="markShadow" x="-10%" y="-10%" width="120%" height="120%">
        <feDropShadow dx="0" dy="10" stdDeviation="12" flood-color="#09090b" flood-opacity="0.24" />
      </filter>
    `,
    strokeWidth: 7,
  },
  {
    name: 'logo-noir-light-mark',
    defs: `
      <linearGradient id="fillGrad" x1="0%" y1="0%" x2="100%" y2="100%">
        <stop offset="0%" stop-color="#ffffff" />
        <stop offset="55%" stop-color="#f4f4f5" />
        <stop offset="100%" stop-color="#d4d4d8" />
      </linearGradient>
      <linearGradient id="strokeGrad" x1="0%" y1="0%" x2="100%" y2="100%">
        <stop offset="0%" stop-color="#ffffff" />
        <stop offset="100%" stop-color="#a1a1aa" />
      </linearGradient>
      <filter id="markShadow" x="-10%" y="-10%" width="120%" height="120%">
        <feDropShadow dx="0" dy="8" stdDeviation="14" flood-color="#ffffff" flood-opacity="0.18" />
      </filter>
    `,
    strokeWidth: 5,
  },
  {
    name: 'logo-espresso-dark-mark',
    defs: `
      <linearGradient id="fillGrad" x1="0%" y1="0%" x2="100%" y2="100%">
        <stop offset="0%" stop-color="#7c4e3a" />
        <stop offset="45%" stop-color="#4e2e21" />
        <stop offset="100%" stop-color="#28160f" />
      </linearGradient>
      <linearGradient id="strokeGrad" x1="0%" y1="0%" x2="100%" y2="100%">
        <stop offset="0%" stop-color="#a87963" />
        <stop offset="50%" stop-color="#3b2117" />
        <stop offset="100%" stop-color="#1f110b" />
      </linearGradient>
      <filter id="markShadow" x="-10%" y="-10%" width="120%" height="120%">
        <feDropShadow dx="0" dy="10" stdDeviation="12" flood-color="#28160f" flood-opacity="0.26" />
      </filter>
    `,
    strokeWidth: 7,
  },
  {
    name: 'logo-espresso-light-mark',
    defs: `
      <linearGradient id="fillGrad" x1="0%" y1="0%" x2="100%" y2="100%">
        <stop offset="0%" stop-color="#fdfaf5" />
        <stop offset="55%" stop-color="#f2e4d3" />
        <stop offset="100%" stop-color="#d7be9f" />
      </linearGradient>
      <linearGradient id="strokeGrad" x1="0%" y1="0%" x2="100%" y2="100%">
        <stop offset="0%" stop-color="#ffffff" />
        <stop offset="100%" stop-color="#c4a481" />
      </linearGradient>
      <filter id="markShadow" x="-10%" y="-10%" width="120%" height="120%">
        <feDropShadow dx="0" dy="8" stdDeviation="12" flood-color="#000000" flood-opacity="0.25" />
      </filter>
    `,
    strokeWidth: 5,
  },
  {
    name: 'logo-espresso-gold-mark',
    defs: `
      <linearGradient id="fillGrad" x1="0%" y1="0%" x2="100%" y2="100%">
        <stop offset="0%" stop-color="#6b4230" />
        <stop offset="48%" stop-color="#3e2419" />
        <stop offset="100%" stop-color="#23130d" />
      </linearGradient>
      <linearGradient id="strokeGrad" x1="0%" y1="0%" x2="100%" y2="100%">
        <stop offset="0%" stop-color="#f7e29c" />
        <stop offset="40%" stop-color="#d4af37" />
        <stop offset="75%" stop-color="#f3d578" />
        <stop offset="100%" stop-color="#9a7418" />
      </linearGradient>
      <filter id="markShadow" x="-10%" y="-10%" width="120%" height="120%">
        <feDropShadow dx="0" dy="10" stdDeviation="12" flood-color="#7c5b10" flood-opacity="0.32" />
      </filter>
    `,
    strokeWidth: 18,
  },
  {
    name: 'logo-espresso-gold-light-mark',
    defs: `
      <linearGradient id="fillGrad" x1="0%" y1="0%" x2="100%" y2="100%">
        <stop offset="0%" stop-color="#fef3b0" />
        <stop offset="35%" stop-color="#e5c158" />
        <stop offset="70%" stop-color="#d4af37" />
        <stop offset="100%" stop-color="#9a7418" />
      </linearGradient>
      <linearGradient id="strokeGrad" x1="0%" y1="0%" x2="100%" y2="100%">
        <stop offset="0%" stop-color="#fff8d6" />
        <stop offset="50%" stop-color="#b5891a" />
        <stop offset="100%" stop-color="#5c3d0c" />
      </linearGradient>
      <filter id="markShadow" x="-10%" y="-10%" width="120%" height="120%">
        <feDropShadow dx="0" dy="10" stdDeviation="14" flood-color="#d4af37" flood-opacity="0.35" />
      </filter>
    `,
    strokeWidth: 8,
  },
];

for (const v of variants) {
  const svg = `<svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 1622.0 1722.0" fill-rule="evenodd">
    <defs>${v.defs}</defs>
    <path d="${pathData}" fill="url(#fillGrad)" stroke="url(#strokeGrad)" stroke-width="${v.strokeWidth}" stroke-linejoin="round" filter="url(#markShadow)" />
  </svg>`;

  const buf = Buffer.from(svg, 'utf8');
  await sharp(buf, { density: 144 })
    .resize(320, 340, { fit: 'contain', background: { r: 0, g: 0, b: 0, alpha: 0 } })
    .png({ compressionLevel: 9 })
    .toFile(resolve(outDir, `${v.name}.png`));

  await sharp(buf, { density: 144 })
    .resize(192, 204, { fit: 'contain', background: { r: 0, g: 0, b: 0, alpha: 0 } })
    .webp({ quality: 92, alphaQuality: 100 })
    .toFile(resolve(outDir, `${v.name}.webp`));

  console.log(`Generated ${v.name}.{png,webp}`);
}
