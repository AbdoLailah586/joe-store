#!/usr/bin/env node
/**
 * Polite Node `fetch` downloader for Batch 3 Shopify storefronts (`kimostore`, `vontx`,
 * `juomla`, `three_egypt`) + converter for browser-captured `targetstoreg` JSON.
 * Saves raw Shopify JSON arrays into `data/scraped_catalog/_raw_shopify_<site>.json`,
 * which `scripts/scrape_batch3.py --from-raw-shopify` converts cleanly into final
 * `data/scraped_catalog/<site>.json` records.
 */

import fs from 'node:fs';
import path from 'node:path';

const OUT_DIR = path.resolve('data/scraped_catalog');
const TARGETSTOREG_SANDBOX_FILE =
  'C:\\Users\\Abdo\\.gemini\\antigravity\\brain\\321d87d7-f271-4ef3-ae8a-e7a70b03162a\\browser_sandbox\\outputs\\step_36.json';

const sleep = ms => new Promise(r => setTimeout(r, ms));

async function fetchJsonPolite(url) {
  for (let attempt = 0; attempt < 4; attempt++) {
    await sleep(1800);
    const res = await fetch(url, {
      headers: {
        'User-Agent':
          'Mozilla/5.0 (Windows NT 10.0; Win64; x64) AppleWebKit/537.36 (KHTML, like Gecko) Chrome/131.0.0.0 Safari/537.36',
        Accept: 'application/json,text/plain,*/*'
      }
    });
    if (res.status === 429) {
      const waitSec = Math.min(75, Number(res.headers.get('retry-after') || 60) + 3);
      console.log(`  [429] ${url.slice(0, 65)} -> sleeping ${waitSec}s...`);
      await sleep(waitSec * 1000);
      continue;
    }
    if (!res.ok) {
      console.log(`  [HTTP ${res.status}] ${url}`);
      return null;
    }
    return await res.json();
  }
  return null;
}

async function fetchPaginated(endpointBase, colLabel) {
  const all = [];
  const sep = endpointBase.includes('?') ? '&' : '?';
  for (let page = 1; page <= 20; page++) {
    const url = `${endpointBase}${sep}limit=250&page=${page}`;
    const data = await fetchJsonPolite(url);
    const products = Array.isArray(data?.products) ? data.products : [];
    if (products.length === 0) break;
    for (const p of products) {
      p.__col_label = colLabel || '';
      all.push(p);
    }
    console.log(`  [p=${page}] +${products.length} (${colLabel})`);
    if (products.length < 250) break;
  }
  return all;
}

async function main() {
  fs.mkdirSync(OUT_DIR, { recursive: true });

  // 0. Copy targetstoreg from browser subagent sandbox if present
  if (fs.existsSync(TARGETSTOREG_SANDBOX_FILE)) {
    const raw = JSON.parse(fs.readFileSync(TARGETSTOREG_SANDBOX_FILE, 'utf8'));
    const prods = Array.isArray(raw?.value) ? raw.value : [];
    fs.writeFileSync(
      path.join(OUT_DIR, '_raw_shopify_targetstoreg.json'),
      JSON.stringify(prods, null, 2),
      'utf8'
    );
    console.log(`[targetstoreg] loaded ${prods.length} products from browser sandbox`);
  }

  // 1. kimostore
  console.log('\n=== Fetching kimostore.net ===');
  const kimoAll = [];
  for (const [slug, label] of [
    ['accessories', 'Accessories'],
    ['earphone-headphone', 'Earphone & Headphone'],
    ['watch-accessories', 'Watch Accessories']
  ]) {
    const rows = await fetchPaginated(`https://kimostore.net/collections/${slug}/products.json`, label);
    kimoAll.push(...rows);
  }
  for (const directHandle of [
    'x-scoot-xs-711-clip-on-type-c-earphone-black',
    'earldom-eh210-bicycle-motorcycle-phone-holder'
  ]) {
    if (!kimoAll.some(p => p.handle === directHandle)) {
      const d = await fetchJsonPolite(`https://kimostore.net/products/${directHandle}.json`);
      if (d?.product) kimoAll.push(d.product);
    }
  }
  fs.writeFileSync(path.join(OUT_DIR, '_raw_shopify_kimostore.json'), JSON.stringify(kimoAll, null, 2));
  console.log(`[kimostore] saved ${kimoAll.length} raw product entries`);

  // 2. vontx
  console.log('\n=== Fetching vontx.com ===');
  const vontxAll = await fetchPaginated('https://vontx.com/products.json', 'Vontx');
  if (!vontxAll.some(p => p.handle === 'anker-zolo-20w-charger-usb-c-cable')) {
    const d = await fetchJsonPolite('https://vontx.com/products/anker-zolo-20w-charger-usb-c-cable.json');
    if (d?.product) vontxAll.push(d.product);
  }
  fs.writeFileSync(path.join(OUT_DIR, '_raw_shopify_vontx.json'), JSON.stringify(vontxAll, null, 2));
  console.log(`[vontx] saved ${vontxAll.length} raw product entries`);

  // 3. juomla
  console.log('\n=== Fetching juomla.net/en ===');
  const juomlaAll = await fetchPaginated('https://juomla.net/en/products.json', 'Juomla');
  const juomlaHandle = '%D8%A7%D8%B3%D8%AA%D8%A7%D9%86%D8%AF-%D9%85%D9%83%D8%AA%D8%A8-%D9%85%D8%B9%D8%AF%D9%86-xscoot-xs807';
  if (!juomlaAll.some(p => encodeURIComponent(p.handle || '') === juomlaHandle || (p.handle || '').includes('xscoot-xs807'))) {
    const d = await fetchJsonPolite(`https://juomla.net/en/products/${juomlaHandle}.json`);
    if (d?.product) juomlaAll.push(d.product);
  }
  fs.writeFileSync(path.join(OUT_DIR, '_raw_shopify_juomla.json'), JSON.stringify(juomlaAll, null, 2));
  console.log(`[juomla] saved ${juomlaAll.length} raw product entries`);

  // 4. three_egypt
  console.log('\n=== Fetching three-egypt.com ===');
  const threeAll = [];
  for (const [slug, label] of [
    ['charging', 'Charging'],
    ['cables', 'Cables'],
    ['airpods', 'Airpods & Audio'],
    ['smart-watch', 'Smart Watch'],
    ['holders', 'Holders'],
    ['audio-list', 'Audio List']
  ]) {
    const rows = await fetchPaginated(`https://three-egypt.com/collections/${slug}/products.json`, label);
    threeAll.push(...rows);
  }
  // Full catalog fallback ensures collections whose handles changed or were hidden still get indexed
  const threeCatalog = await fetchPaginated('https://three-egypt.com/products.json', 'Three Egypt');
  threeAll.push(...threeCatalog);
  for (const directHandle of [
    'x-scoot-magnetic-suction-cup-holder-xs-812',
    'lito-magnetic-power-bank-5000mah-lp08'
  ]) {
    if (!threeAll.some(p => p.handle === directHandle)) {
      const d = await fetchJsonPolite(`https://three-egypt.com/products/${directHandle}.json`);
      if (d?.product) threeAll.push(d.product);
    }
  }
  fs.writeFileSync(path.join(OUT_DIR, '_raw_shopify_three_egypt.json'), JSON.stringify(threeAll, null, 2));
  console.log(`[three_egypt] saved ${threeAll.length} raw product entries`);
}

main().catch(err => {
  console.error(err);
  process.exit(1);
});
