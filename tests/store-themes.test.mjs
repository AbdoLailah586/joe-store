import test from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import path from 'node:path';
import { createRequire } from 'node:module';
import ts from 'typescript';
import React from 'react';
import { renderToString } from 'react-dom/server';

const require = createRequire(import.meta.url);
const project = path.resolve(import.meta.dirname, '..');
const loaded = new Map();

function loadSource(relative, extraStubs = {}) {
  const key = `${relative}:${Object.keys(extraStubs).sort().join(',')}`;
  const filename = path.join(project, relative);
  if (loaded.has(key)) return loaded.get(key);
  const code = ts.transpileModule(fs.readFileSync(filename, 'utf8'), {
    fileName: filename,
    compilerOptions: {
      target: ts.ScriptTarget.ES2020,
      module: ts.ModuleKind.CommonJS,
      jsx: ts.JsxEmit.ReactJSX,
      esModuleInterop: true,
    },
  }).outputText;
  const module = { exports: {} };
  loaded.set(key, module.exports);
  const sourceRequire = (id) => {
    if (extraStubs[id]) return extraStubs[id];
    if (!id.startsWith('.')) return require(id);
    const base = path.resolve(path.dirname(filename), id);
    if (id.endsWith('.js')) return require(base);
    const resolved = ['.ts', '.tsx'].map((ext) => base + ext).find(fs.existsSync);
    return loadSource(path.relative(project, resolved), extraStubs);
  };
  new Function('require', 'module', 'exports', '__filename', '__dirname', code)(
    sourceRequire,
    module,
    module.exports,
    filename,
    path.dirname(filename)
  );
  return module.exports;
}

test('storeThemes registry defines all 4 official themes with valid assets on disk', () => {
  const { ORDERED_STORE_THEMES, STORE_THEMES, normalizeStoreTheme } = loadSource('src/utils/storeThemes.ts');
  assert.deepEqual(
    ORDERED_STORE_THEMES.map((t) => t.id),
    ['monochrome_noir', 'vanilla_espresso', 'vanilla_espresso_gold', 'royal_gold']
  );

  for (const id of ['monochrome_noir', 'vanilla_espresso', 'vanilla_espresso_gold', 'royal_gold']) {
    assert.equal(normalizeStoreTheme(id), id);
    const meta = STORE_THEMES[id];
    assert.equal(meta.swatches.length, 3);
    for (const relPath of [meta.logoLight, meta.logoDark, meta.logoWatermark, meta.logoFallbackLight, meta.logoFallbackDark]) {
      const cleanRel = relPath.split('?')[0].replace(/^\//, '');
      assert.ok(fs.existsSync(path.join(project, 'public', cleanRel)), `Missing public asset: ${cleanRel}`);
    }
  }

  assert.equal(normalizeStoreTheme('titanium_blue'), 'royal_gold');
  assert.equal(normalizeStoreTheme('emerald_tech'), 'royal_gold');
  assert.equal(normalizeStoreTheme(''), 'royal_gold');
  assert.equal(normalizeStoreTheme(null), 'royal_gold');
});

test('readStoredSettings persists valid active_theme values and falls back safely', () => {
  const { readStoredSettings } = loadSource('src/utils/browserStorage.ts');
  const { defaultSettings } = loadSource('src/utils/whatsappService.ts');

  for (const theme of ['monochrome_noir', 'vanilla_espresso', 'vanilla_espresso_gold', 'royal_gold']) {
    globalThis.localStorage = {
      getItem: (k) => (k === 'joe_store_settings' ? JSON.stringify({ active_theme: theme }) : null),
    };
    const settings = readStoredSettings(defaultSettings);
    assert.equal(settings.active_theme, theme);
  }

  globalThis.localStorage = {
    getItem: (k) => (k === 'joe_store_settings' ? JSON.stringify({ active_theme: 'titanium_blue' }) : null),
  };
  assert.equal(readStoredSettings(defaultSettings).active_theme, 'royal_gold');
  delete globalThis.localStorage;
});

test('JoeStoreLogo switches logo mark and brand colors per theme and surface', () => {
  const { JoeStoreLogo } = loadSource('src/components/JoeStoreLogo.tsx', {
    '../context/LanguageContext': { useLanguage: () => ({ language: 'ar' }) },
    '../context/StoreContext': { useOptionalStore: () => null },
  });

  const noirLight = renderToString(React.createElement(JoeStoreLogo, { themeOverride: 'monochrome_noir', forceSurface: 'light' }));
  assert.match(noirLight, /\/logos\/logo-noir-dark-mark\.webp/);
  assert.match(noirLight, /text-zinc-950/);

  const noirDark = renderToString(React.createElement(JoeStoreLogo, { themeOverride: 'monochrome_noir', tone: 'on-dark' }));
  assert.match(noirDark, /\/logos\/logo-noir-light-mark\.webp/);
  assert.match(noirDark, /text-white/);

  const espressoLight = renderToString(React.createElement(JoeStoreLogo, { themeOverride: 'vanilla_espresso', forceSurface: 'light' }));
  assert.match(espressoLight, /\/logos\/logo-espresso-dark-mark\.webp/);

  const espressoGoldLight = renderToString(React.createElement(JoeStoreLogo, { themeOverride: 'vanilla_espresso_gold', forceSurface: 'light' }));
  assert.match(espressoGoldLight, /\/logos\/logo-espresso-gold-mark\.webp/);

  const original = renderToString(React.createElement(JoeStoreLogo, { themeOverride: 'royal_gold', tone: 'on-yellow' }));
  assert.match(original, /\/logo-sm\.webp\?v=2/);
  assert.match(original, /bg-slate-950/);
});

test('ThemeStudioCard renders all 4 theme presets with active selection state', () => {
  const iconStub = new Proxy({}, { get: () => () => null });
  const storeStub = {
    useStore: () => ({
      settings: { active_theme: 'vanilla_espresso_gold' },
      updateSettings: async () => true,
      themeMode: 'light',
      toggleThemeMode: () => {},
      navigate: () => {},
    }),
    useOptionalStore: () => null,
  };
  const langStub = { useLanguage: () => ({ language: 'ar' }) };
  const { ThemeStudioCard } = loadSource('src/pages/admin/ThemeStudioCard.tsx', {
    'lucide-react': iconStub,
    '../../context/StoreContext': storeStub,
    '../context/StoreContext': storeStub,
    '../../context/LanguageContext': langStub,
    '../context/LanguageContext': langStub,
  });

  const html = renderToString(React.createElement(ThemeStudioCard));
  assert.match(html, /data-testid="theme-preset-monochrome_noir"/);
  assert.match(html, /data-testid="theme-preset-vanilla_espresso"/);
  assert.match(html, /data-testid="theme-preset-vanilla_espresso_gold"[^>]*aria-pressed="true"/);
  assert.match(html, /data-testid="theme-preset-royal_gold"/);
});

test('resolveEffectiveStoreTheme persists URL theme preview across in-app route transitions and resets cleanly', () => {
  const { resolveEffectiveStoreTheme, clearStoreThemePreview } = loadSource('src/utils/storeThemes.ts');
  const sessionMap = new Map();
  globalThis.window = {
    location: { search: '?theme=monochrome_noir' },
    sessionStorage: {
      getItem: (k) => (sessionMap.has(k) ? sessionMap.get(k) : null),
      setItem: (k, v) => sessionMap.set(k, String(v)),
      removeItem: (k) => sessionMap.delete(k),
    },
  };

  assert.equal(resolveEffectiveStoreTheme('royal_gold'), 'monochrome_noir');
  // Navigating to /catalog without ?theme= preserves the session preview
  globalThis.window.location.search = '';
  assert.equal(resolveEffectiveStoreTheme('royal_gold'), 'monochrome_noir');
  // Clearing returns to configured active_theme
  clearStoreThemePreview();
  assert.equal(resolveEffectiveStoreTheme('royal_gold'), 'royal_gold');
  delete globalThis.window;
});

test('themes.css and routing config support all 4 storefront themes and static logo paths', () => {
  const themesCss = fs.readFileSync(path.join(project, 'src/themes.css'), 'utf8');
  for (const id of ['monochrome_noir', 'vanilla_espresso', 'vanilla_espresso_gold', 'royal_gold']) {
    assert.match(themesCss, new RegExp(`data-theme="${id}"`), `themes.css missing rules for ${id}`);
  }
  assert.match(themesCss, /\.joe-footer/);
  assert.match(themesCss, /\.joe-button-primary/);
  assert.match(themesCss, /\.joe-top-highlights/);
  assert.match(themesCss, /\.joe-liquid-glass-dock/);

  const vercel = JSON.parse(fs.readFileSync(path.join(project, 'vercel.json'), 'utf8'));
  const spa = new RegExp('^' + vercel.rewrites[0].source + '$');
  assert.equal(spa.test('/logos/logo-noir-dark-mark.webp'), false);
});
