import test from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import ts from 'typescript';
import { createRequire } from 'node:module';

const require = createRequire(import.meta.url);
function compile(file, mocks = {}) {
  const code = ts.transpileModule(
    fs.readFileSync(new URL('../' + file, import.meta.url), 'utf8'),
    {
      compilerOptions: {
        target: ts.ScriptTarget.ES2020,
        module: ts.ModuleKind.CommonJS,
        esModuleInterop: true,
      },
    }
  ).outputText;
  const module = { exports: {} };
  new Function('require', 'module', 'exports', code)(id => mocks[id] || require(id), module, module.exports);
  return module.exports;
}

const idx = compile('src/pages/admin/adminSearchIndex.ts');

test('admin deep search finds settings across pages despite missing Arabic hamzas/taa marbouta', () => {
  const freeShipHits = idx.searchAdminDeepIndex('تفعيل الشحن المجانى عند الوص');
  assert.ok(freeShipHits.length > 0);
  assert.equal(freeShipHits[0].section, 'settings');
  assert.equal(freeShipHits[0].id, 'set-free-shipping-toggle');

  const instapay = idx.searchAdminDeepIndex('انستاباي');
  assert.ok(instapay.some(h => h.section === 'settings' && h.labelAr.includes('إنستاباي')));

  const llm = idx.searchAdminDeepIndex('llm');
  assert.ok(llm.some(h => h.section === 'ai_agent'));

  const rag = idx.searchAdminDeepIndex('rag');
  assert.ok(rag.some(h => h.section === 'ai_agent'));

  const twoFa = idx.searchAdminDeepIndex('2fa');
  assert.ok(twoFa.some(h => h.section === 'security'));

  const barcode = idx.searchAdminDeepIndex('باركود');
  assert.ok(barcode.some(h => h.section === 'labels' || h.section === 'stocktake'));

  const coupon = idx.searchAdminDeepIndex('كوبون');
  assert.ok(coupon.some(h => h.section === 'settings'));

  const deposit = idx.searchAdminDeepIndex('عربون');
  assert.ok(deposit.some(h => h.section === 'settings'));
});

test('admin deep search enforces allowed section permissions (RBAC)', () => {
  const denied = idx.searchAdminDeepIndex('تفعيل الشحن المجاني', ['screens', 'covers']);
  assert.equal(denied.length, 0);

  const permitted = idx.searchAdminDeepIndex('تفعيل الشحن المجاني', ['settings']);
  assert.equal(permitted.length, 1);
  assert.equal(permitted[0].section, 'settings');
});
