import test from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import ts from 'typescript';
import React from 'react';
import { renderToString } from 'react-dom/server';
import { createRequire } from 'node:module';

const require = createRequire(import.meta.url);

function compile(file, mocks = {}) {
  const source = fs.readFileSync(new URL('../' + file, import.meta.url), 'utf8');
  const code = ts.transpileModule(source, {
    compilerOptions: {
      target: ts.ScriptTarget.ES2020,
      module: ts.ModuleKind.CommonJS,
      jsx: ts.JsxEmit.ReactJSX,
      esModuleInterop: true
    }
  }).outputText;
  const module = { exports: {} };
  new Function('require', 'module', 'exports', code)(id => mocks[id] || require(id), module, module.exports);
  return module.exports;
}

const icons = new Proxy({}, { get: () => () => null });

test('InfiniteCarouselMarquee renders 4 loop copies plus left/right controls for free bidirectional swipe', () => {
  const { InfiniteCarouselMarquee } = compile('src/components/InfiniteCarouselMarquee.tsx', {
    react: React,
    'lucide-react': icons
  });

  const html = renderToString(
    React.createElement(InfiniteCarouselMarquee, {
      ariaLabel: 'تسوق حسب الفئات',
      cycleDurationSec: 52,
      itemsCount: 2,
      ar: true,
      renderCopy: (copyIdx) => [
        React.createElement('button', { key: `cat-1-${copyIdx}`, type: 'button' }, 'شواحن'),
        React.createElement('button', { key: `cat-2-${copyIdx}`, type: 'button' }, 'سماعات')
      ]
    })
  );

  assert.match(html, /aria-label="تحريك لليسار"/);
  assert.match(html, /aria-label="تحريك لليمين"/);
  assert.match(html, /joe-marquee-interactive/);
  assert.equal((html.match(/شواحن/g) || []).length, 4);
  assert.equal((html.match(/سماعات/g) || []).length, 4);
});

test('Home wires faster category marquee (52s) and original brand speed (80s/strip = 160s/2x) with bidirectional controls', () => {
  const homeSrc = fs.readFileSync(new URL('../src/pages/Home.tsx', import.meta.url), 'utf8');
  assert.match(homeSrc, /InfiniteCarouselMarquee/);
  assert.match(homeSrc, /ariaLabel=\{ar \? "تسوق حسب الفئات" : "Shop by Category"\}[\s\S]*?cycleDurationSec=\{52\}/);
  assert.match(homeSrc, /ariaLabel=\{ar \? "تسوق حسب العلامة التجارية" : "Shop by Brand"\}[\s\S]*?cycleDurationSec=\{80\}/);
});
