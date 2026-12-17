import React, { useState } from 'react';
import { Palette, Check, Sparkles, ExternalLink, Sun, Moon, Loader2 } from 'lucide-react';
import { useStore } from '../../context/StoreContext';
import { useLanguage } from '../../context/LanguageContext';
import { JoeStoreLogo } from '../../components/JoeStoreLogo';
import {
  ORDERED_STORE_THEMES,
  normalizeStoreTheme,
  StoreThemeId,
  StoreThemeMeta,
} from '../../utils/storeThemes';

function previewPalette(id: StoreThemeId) {
  switch (id) {
    case 'monochrome_noir':
      return {
        canvasBg: '#e8eaef',
        headerBg: '#f8f9fb',
        utilityBg: '#22252d',
        utilityText: '#e4e7f0',
        cardBg: '#dfe2ea',
        cardBorder: '#9ea4b4',
        textMain: '#18191e',
        textMuted: '#464954',
        btnBg: 'linear-gradient(135deg, #3c404b 0%, #242730 100%)',
        btnText: '#f8f9fb',
        btnRadius: '10px',
        footerBg: '#22252d',
        footerText: '#dce0ea',
        ring: 'border-zinc-700 bg-zinc-500/10 shadow-lg',
        grainLight:
          "url(\"data:image/svg+xml,%3Csvg xmlns='http://www.w3.org/2000/svg' width='24' height='24' viewBox='0 0 24 24'%3E%3Cg fill='%2318191e' fill-opacity='0.05'%3E%3Ccircle cx='3' cy='4' r='1.0'/%3E%3Ccircle cx='16' cy='5' r='1.1'/%3E%3Ccircle cx='6' cy='9' r='0.95'/%3E%3Ccircle cx='19' cy='11' r='1.0'/%3E%3Ccircle cx='10' cy='16' r='1.1'/%3E%3Ccircle cx='22' cy='15' r='0.95'/%3E%3Ccircle cx='5' cy='21' r='1.0'/%3E%3Ccircle cx='14' cy='22' r='0.85'/%3E%3C/g%3E%3C/svg%3E\")",
        grainDark:
          "url(\"data:image/svg+xml,%3Csvg xmlns='http://www.w3.org/2000/svg' width='24' height='24' viewBox='0 0 24 24'%3E%3Cg fill='%23000000' fill-opacity='0.18'%3E%3Ccircle cx='3' cy='4' r='1.1'/%3E%3Ccircle cx='16' cy='5' r='1.2'/%3E%3Ccircle cx='6' cy='9' r='1.0'/%3E%3Ccircle cx='19' cy='11' r='1.1'/%3E%3Ccircle cx='10' cy='16' r='1.2'/%3E%3Ccircle cx='5' cy='21' r='1.1'/%3E%3C/g%3E%3Cg fill='%23ffffff' fill-opacity='0.045'%3E%3Ccircle cx='2.3' cy='3.3' r='0.85'/%3E%3Ccircle cx='15.3' cy='4.3' r='0.9'/%3E%3Ccircle cx='5.3' cy='8.3' r='0.8'/%3E%3Ccircle cx='18.3' cy='10.3' r='0.85'/%3E%3Ccircle cx='9.3' cy='15.3' r='0.9'/%3E%3C/g%3E%3C/svg%3E\")",
      };
    case 'vanilla_espresso':
      return {
        canvasBg: '#f6efe6',
        headerBg: '#fdfbf7',
        utilityBg: '#2b1912',
        utilityText: '#faf5ee',
        cardBg: '#fdfbf7',
        cardBorder: '#d8c3ab',
        textMain: '#261610',
        textMuted: '#6f564a',
        btnBg: 'linear-gradient(135deg, #5b3525 0%, #3a1f14 100%)',
        btnText: '#faf5ee',
        btnRadius: '14px',
        footerBg: '#2b1912',
        footerText: '#f5ebe0',
        ring: 'border-[#4a2c20] bg-[#4a2c20]/5 shadow-lg',
      };
    case 'vanilla_espresso_gold':
      return {
        canvasBg: '#f7f1e8',
        headerBg: '#fdfbf7',
        utilityBg: '#22120c',
        utilityText: '#f7e29c',
        cardBg: '#fdfbf7',
        cardBorder: '#d4af37',
        textMain: '#24140e',
        textMuted: '#6c4f41',
        btnBg: 'linear-gradient(135deg, #f7e29c 0%, #d4af37 52%, #b5891a 100%)',
        btnText: '#23130d',
        btnRadius: '12px',
        footerBg: 'linear-gradient(135deg, #22120c 0%, #382016 100%)',
        footerText: '#f7e29c',
        ring: 'border-[#c59b27] bg-[#d4af37]/10 shadow-lg',
      };
    case 'royal_gold':
    default:
      return {
        canvasBg: '#faf9f6',
        headerBg: '#fffefb',
        utilityBg: '#0f172a',
        utilityText: '#fef9c3',
        cardBg: '#ffffff',
        cardBorder: '#e6e6de',
        textMain: '#252722',
        textMuted: '#64685d',
        btnBg: '#d7542b',
        btnText: '#ffffff',
        btnRadius: '8px',
        footerBg: 'linear-gradient(135deg, #fde047 0%, #facc15 52%, #f59e0b 100%)',
        footerText: '#0f172a',
        ring: 'border-amber-500 bg-amber-500/10 shadow-glow-gold',
      };
  }
}

export const ThemeStudioCard: React.FC = () => {
  const { settings, updateSettings, themeMode, toggleThemeMode, navigate } = useStore();
  const { language } = useLanguage();
  const ar = language === 'ar';

  const activeTheme = normalizeStoreTheme(settings.active_theme);
  const [savingTheme, setSavingTheme] = useState<StoreThemeId | null>(null);
  const [statusNote, setStatusNote] = useState<{ ok: boolean; text: string } | null>(null);

  const handleSelectTheme = async (theme: StoreThemeMeta) => {
    setSavingTheme(theme.id);
    setStatusNote(null);
    const saved = await updateSettings({ active_theme: theme.id });
    setSavingTheme(null);
    if (saved) {
      setStatusNote({
        ok: true,
        text: ar
          ? `تم تفعيل ثيم "${theme.name_ar}" وتحديث الشعار والأزرار والهيدر والفوتر على كامل المتجر.`
          : `Activated "${theme.name_en}" across logo, header, footer, buttons & storefront.`,
      });
    } else {
      setStatusNote({
        ok: false,
        text: ar
          ? 'تم تطبيق الثيم محلياً لكن تعذر الحفظ في الخادم — تأكد من الاتصال والصلاحيات.'
          : 'Applied locally, but failed to persist to server.',
      });
    }
  };

  return (
    <div className="p-6 rounded-3xl bg-white border border-slate-200 space-y-5">
      <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-3 border-b border-slate-200 pb-4">
        <div>
          <h3 className="font-bold text-base text-slate-900 flex items-center gap-2">
            <Palette className="w-5 h-5 text-amber-700" />
            <span>
              {ar
                ? 'استوديو هوية وثيمات المتجر (4 ثيمات متكاملة)'
                : 'Brand Identity & Storefront Theme Studio (4 Themes)'}
            </span>
          </h3>
          <p className="text-xs text-slate-600 mt-1">
            {ar
              ? 'اختر الثيم المطلوب ليتم تغيير المتجر بالكامل: الشعار (اللوجو)، الهيدر، الفوتر، شكل وألوان الأزرار، البطاقات، شريط المزايا وقوائم الشراء.'
              : 'Switching a theme transforms the entire storefront: logo mark, header, footer, button theme, cards, drawers & navigation.'}
          </p>
        </div>

        <div className="flex flex-wrap items-center gap-2 shrink-0">
          <button
            type="button"
            onClick={toggleThemeMode}
            className="px-3 py-2 rounded-xl border border-slate-200 bg-slate-50 hover:bg-slate-100 text-slate-800 font-bold text-xs inline-flex items-center gap-1.5 transition-colors"
          >
            {themeMode === 'dark' ? <Sun className="w-4 h-4 text-amber-600" /> : <Moon className="w-4 h-4 text-slate-700" />}
            <span>
              {themeMode === 'dark'
                ? (ar ? 'الوضع النهاري للمتجر' : 'Light Store Mode')
                : (ar ? 'الوضع الداكن للمتجر' : 'Dark Store Mode')}
            </span>
          </button>
          <button
            type="button"
            onClick={() => navigate('home')}
            className="px-3.5 py-2 rounded-xl bg-slate-900 hover:bg-slate-800 text-white font-bold text-xs inline-flex items-center gap-1.5 transition-colors"
          >
            <span>{ar ? 'معاينة المتجر الآن' : 'Preview Storefront'}</span>
            <ExternalLink className="w-3.5 h-3.5" />
          </button>
        </div>
      </div>

      {statusNote && (
        <div
          role="status"
          className={`p-3 rounded-2xl border text-xs font-bold flex items-center gap-2 ${
            statusNote.ok
              ? 'bg-emerald-50 border-emerald-200 text-emerald-800'
              : 'bg-amber-50 border-amber-200 text-amber-900'
          }`}
        >
          <Sparkles className="w-4 h-4 shrink-0" />
          <span>{statusNote.text}</span>
        </div>
      )}

      <div className="grid grid-cols-1 md:grid-cols-2 gap-4">
        {ORDERED_STORE_THEMES.map((theme) => {
          const isSelected = activeTheme === theme.id;
          const isSaving = savingTheme === theme.id;
          const pv = previewPalette(theme.id);

          return (
            <button
              key={theme.id}
              type="button"
              data-testid={`theme-preset-${theme.id}`}
              aria-pressed={isSelected}
              onClick={() => handleSelectTheme(theme)}
              className={`group text-start p-4 rounded-2xl border-2 transition-all duration-200 flex flex-col gap-3.5 ${
                isSelected
                  ? pv.ring
                  : 'border-slate-200 bg-slate-50/60 hover:bg-white hover:border-slate-300'
              }`}
            >
              {/* Top Meta Row */}
              <div className="flex items-start justify-between gap-3 w-full">
                <div className="flex items-center gap-2.5 min-w-0">
                  <span className="px-2 py-0.5 rounded-lg bg-slate-900 text-white text-[10px] font-black shrink-0">
                    {ar ? `ثيم ${theme.order}` : `Theme ${theme.order}`}
                  </span>
                  <strong className="text-slate-900 text-xs sm:text-sm font-black truncate">
                    {ar ? theme.name_ar : theme.name_en}
                  </strong>
                </div>

                <div className="flex items-center gap-1.5 shrink-0">
                  <div className="flex items-center -space-x-1 rtl:space-x-reverse">
                    {theme.swatches.map((hex, idx) => (
                      <span
                        key={idx}
                        style={{ backgroundColor: hex }}
                        className="w-4 h-4 rounded-full border border-white shadow-xs"
                        title={hex}
                      />
                    ))}
                  </div>
                  {isSaving ? (
                    <Loader2 className="w-4 h-4 animate-spin text-slate-600" />
                  ) : isSelected ? (
                    <span className="inline-flex items-center gap-1 px-2 py-0.5 rounded-full bg-emerald-600 text-white text-[10px] font-bold">
                      <Check className="w-3 h-3" />
                      <span>{ar ? 'مفعّل' : 'Active'}</span>
                    </span>
                  ) : null}
                </div>
              </div>

              {/* Mini Storefront Live Preview Box */}
              <div
                style={{
                  backgroundColor: pv.canvasBg,
                  borderColor: pv.cardBorder,
                }}
                className="w-full rounded-xl border overflow-hidden shadow-xs pointer-events-none select-none"
              >
                {/* Mini Utility Bar */}
                <div
                  style={{
                    backgroundColor: pv.utilityBg,
                    backgroundImage: pv.grainDark
                      ? `linear-gradient(90deg, rgba(24,26,33,0.94) 0%, rgba(28,31,39,0.2) 32%, rgba(24,26,33,0.95) 85%), ${pv.grainDark}`
                      : undefined,
                    backgroundSize: pv.grainDark ? '100% 100%, 10px 10px' : undefined,
                    color: pv.utilityText,
                  }}
                  className="px-3 py-1 text-[9px] font-bold flex items-center justify-between"
                >
                  <span>{ar ? 'جو ستور · المنصورة' : 'JOE STORE · Mansoura'}</span>
                  <span className="opacity-80">{ar ? 'شحن سريع' : 'Fast Shipping'}</span>
                </div>

                {/* Mini Header with Real Theme Logo */}
                <div
                  style={{ backgroundColor: pv.headerBg, borderColor: pv.cardBorder }}
                  className="px-3 py-2 border-b flex items-center justify-between gap-2"
                >
                  <JoeStoreLogo
                    themeOverride={theme.id}
                    forceSurface="light"
                    size="sm"
                    showSubtitle={false}
                  />
                  <span
                    style={{
                      backgroundColor: pv.grainDark ? '#252831' : undefined,
                      backgroundImage: pv.grainDark ? `${pv.grainDark}, ${pv.btnBg}` : pv.btnBg,
                      backgroundSize: pv.grainDark ? '10px 10px, 100% 100%' : undefined,
                      color: pv.btnText,
                      borderRadius: pv.btnRadius,
                    }}
                    className="px-2.5 py-1 text-[10px] font-extrabold shadow-xs"
                  >
                    {ar ? 'أضف للسلة' : 'Add to Cart'}
                  </span>
                </div>

                {/* Mini Content & Card + Footer Strip */}
                <div className="p-2.5 flex items-center justify-between gap-2">
                  <div
                    style={{
                      backgroundColor: pv.cardBg,
                      backgroundImage: pv.grainLight
                        ? `radial-gradient(ellipse 65% 65% at 75% 30%, rgba(223,226,234,0.05) 0%, rgba(223,226,234,0.92) 78%), ${pv.grainLight}`
                        : undefined,
                      backgroundSize: pv.grainLight ? '100% 100%, 10px 10px' : undefined,
                      borderColor: pv.cardBorder,
                      color: pv.textMain,
                    }}
                    className="flex-1 rounded-lg border px-2.5 py-1.5 flex items-center justify-between"
                  >
                    <span className="text-[10px] font-bold truncate">
                      {ar ? 'iPhone / إكسسوار أصلي' : 'iPhone / Original Gear'}
                    </span>
                    <span style={{ color: pv.textMuted }} className="text-[9px] font-bold font-outfit">
                      EGP
                    </span>
                  </div>
                  <div
                    style={{
                      backgroundColor: pv.footerBg,
                      backgroundImage: pv.grainDark
                        ? `radial-gradient(ellipse 65% 65% at 30% 30%, rgba(30,33,42,0.05) 0%, rgba(24,26,33,0.95) 78%), ${pv.grainDark}, linear-gradient(135deg, ${pv.footerBg}, ${pv.footerBg})`
                        : pv.footerBg,
                      backgroundSize: pv.grainDark ? '100% 100%, 10px 10px, 100% 100%' : undefined,
                      color: pv.footerText,
                    }}
                    className="px-2.5 py-1.5 rounded-lg text-[9px] font-bold shrink-0"
                  >
                    {ar ? 'الفوتر' : 'Footer'}
                  </div>
                </div>
              </div>

              {/* Description & Button Signature */}
              <div className="space-y-1.5 w-full">
                <p className="text-[11px] font-bold text-slate-700">
                  {ar ? theme.tagline_ar : theme.tagline_en}
                </p>
                <p className="text-[11px] text-slate-600 leading-relaxed">
                  {ar ? theme.description_ar : theme.description_en}
                </p>
                <div className="pt-1">
                  <span className="inline-flex items-center gap-1.5 px-2.5 py-1 rounded-lg bg-slate-100 border border-slate-200 text-[10px] font-bold text-slate-700">
                    <Sparkles className="w-3 h-3 text-amber-600" />
                    <span>{ar ? theme.buttonStyle_ar : theme.buttonStyle_en}</span>
                  </span>
                </div>
              </div>
            </button>
          );
        })}
      </div>
    </div>
  );
};
