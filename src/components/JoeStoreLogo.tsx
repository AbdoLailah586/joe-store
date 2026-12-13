import React from 'react';
import { useLanguage } from '../context/LanguageContext';
import { useOptionalStore } from '../context/StoreContext';
import { getStoreThemeMeta, normalizeStoreTheme, resolveEffectiveStoreTheme, StoreThemeId } from '../utils/storeThemes';

interface LogoProps {
  className?: string;
  size?: 'sm' | 'md' | 'lg' | 'xl';
  showSubtitle?: boolean;
  variant?: 'full' | 'icon-only' | 'horizontal';
  tone?: 'default' | 'on-yellow' | 'on-dark';
  themeOverride?: StoreThemeId;
  forceSurface?: 'light' | 'dark';
}

export const JoeStoreLogo: React.FC<LogoProps> = ({
  className = '',
  size = 'md',
  showSubtitle = true,
  variant = 'horizontal',
  tone = 'default',
  themeOverride,
  forceSurface,
}) => {
  const { language } = useLanguage();
  const store = useOptionalStore();

  const activeTheme = themeOverride
    ? normalizeStoreTheme(themeOverride)
    : resolveEffectiveStoreTheme(store?.settings?.active_theme);
  const themeMeta = getStoreThemeMeta(activeTheme);
  const isOnYellow = tone === 'on-yellow';
  const isDarkSurface =
    forceSurface === 'dark' ||
    tone === 'on-dark' ||
    (forceSurface !== 'light' && !isOnYellow && store?.themeMode === 'dark');

  const iconDimensions = {
    sm: 'w-8 h-9',
    md: 'w-10 h-11',
    lg: 'w-14 h-15',
    xl: 'w-20 h-22',
  }[size];

  const titleSize = {
    sm: 'text-sm sm:text-base',
    md: 'text-lg sm:text-xl',
    lg: 'text-2xl sm:text-[26px]',
    xl: 'text-3xl sm:text-4xl',
  }[size];

  const primarySrc =
    activeTheme === 'royal_gold'
      ? size === 'xl'
        ? '/logo.webp?v=2'
        : '/logo-sm.webp?v=2'
      : isDarkSurface
        ? themeMeta.logoDark
        : themeMeta.logoLight;

  const fallbackSrc =
    activeTheme === 'royal_gold'
      ? '/logo.png?v=2'
      : isDarkSurface
        ? themeMeta.logoFallbackDark
        : themeMeta.logoFallbackLight;

  const palette = (() => {
    if (activeTheme === 'monochrome_noir') {
      if (isDarkSurface) {
        return {
          glow: 'bg-white/15 group-hover:bg-white/25',
          shadow: 'drop-shadow-[0_3px_12px_rgba(255,255,255,0.22)]',
          joe: 'text-white',
          store: 'text-zinc-300',
          badge: 'bg-white/15 text-white border border-white/30',
          dot: 'bg-white',
          subtitle: 'text-zinc-300',
        };
      }
      return {
        glow: 'bg-zinc-900/10 group-hover:bg-zinc-900/20',
        shadow: 'drop-shadow-[0_3px_10px_rgba(9,9,11,0.22)]',
        joe: 'text-zinc-950',
        store: 'text-zinc-600',
        badge: 'bg-zinc-950 text-white border border-zinc-800',
        dot: 'bg-zinc-900',
        subtitle: 'text-zinc-600',
      };
    }

    if (activeTheme === 'vanilla_espresso') {
      if (isDarkSurface) {
        return {
          glow: 'bg-[#efe2d2]/15 group-hover:bg-[#efe2d2]/25',
          shadow: 'drop-shadow-[0_3px_12px_rgba(239,226,210,0.2)]',
          joe: 'text-[#faf5ee]',
          store: 'text-[#d8c0a6]',
          badge: 'bg-[#faf5ee]/15 text-[#faf5ee] border border-[#faf5ee]/25',
          dot: 'bg-[#efe2d2]',
          subtitle: 'text-[#dcc8b4]',
        };
      }
      return {
        glow: 'bg-[#7c4e3a]/15 group-hover:bg-[#7c4e3a]/25',
        shadow: 'drop-shadow-[0_3px_10px_rgba(74,44,32,0.26)]',
        joe: 'text-[#261610]',
        store: 'text-[#6f4736]',
        badge: 'bg-[#4a2c20] text-[#faf5ee] border border-[#3a1f14]',
        dot: 'bg-[#5c3828]',
        subtitle: 'text-[#6f564a]',
      };
    }

    if (activeTheme === 'vanilla_espresso_gold') {
      if (isDarkSurface) {
        return {
          glow: 'bg-[#d4af37]/25 group-hover:bg-[#d4af37]/40',
          shadow: 'drop-shadow-[0_3px_12px_rgba(212,175,55,0.35)]',
          joe: 'bg-gradient-to-r from-[#fef08a] via-[#e5c158] to-[#d4af37] bg-clip-text text-transparent',
          store: 'text-[#faf3e8]',
          badge: 'bg-[#d4af37]/20 text-[#f7e29c] border border-[#d4af37]/50',
          dot: 'bg-[#e5c158]',
          subtitle: 'text-[#e3d0ba]',
        };
      }
      return {
        glow: 'bg-[#d4af37]/20 group-hover:bg-[#d4af37]/35',
        shadow: 'drop-shadow-[0_3px_10px_rgba(139,101,17,0.3)]',
        joe: 'bg-gradient-to-r from-[#8b6511] via-[#d4af37] to-[#9a7418] bg-clip-text text-transparent',
        store: 'text-[#24140e]',
        badge: 'bg-[#2b1912] text-[#f7e29c] border border-[#d4af37]/60',
        dot: 'bg-[#b5891a]',
        subtitle: 'text-[#583c30]',
      };
    }

    // Default Theme 4: royal_gold (Original)
    return {
      glow: 'bg-amber-500/20 group-hover:bg-amber-400/35',
      shadow: isOnYellow
        ? 'drop-shadow-[0_2px_6px_rgba(251,191,36,0.45)]'
        : 'drop-shadow-[0_3px_10px_rgba(217,119,6,0.3)]',
      joe: isOnYellow
        ? 'text-slate-950'
        : isDarkSurface
          ? 'bg-gradient-to-r from-amber-200 via-amber-400 to-amber-200 bg-clip-text text-transparent'
          : 'bg-gradient-to-r from-amber-700 via-amber-500 to-amber-700 bg-clip-text text-transparent',
      store: isOnYellow
        ? 'text-slate-900'
        : isDarkSurface
          ? 'text-white'
          : 'text-slate-900 dark:text-white',
      badge: isOnYellow
        ? 'bg-slate-950 text-amber-300 border border-slate-900'
        : 'bg-amber-500/15 text-amber-800 border border-amber-500/30',
      dot: 'bg-emerald-700',
      subtitle: isOnYellow ? 'text-slate-900/80' : 'text-slate-500',
    };
  })();

  return (
    <div className={`flex items-center gap-2.5 sm:gap-3 select-none ${className}`}>
      {/* Official Theme-Synced Logo Mark */}
      <div
        className={`relative flex-shrink-0 ${iconDimensions} transition-transform duration-300 hover:scale-105 group ${
          isOnYellow
            ? 'rounded-xl bg-slate-950 p-1.5 shadow-md ring-1 ring-slate-900/20'
            : ''
        }`}
      >
        {!isOnYellow && (
          <div className={`absolute inset-0 blur-md rounded-2xl -z-10 transition-all scale-110 ${palette.glow}`} />
        )}

        <img
          key={`${activeTheme}-${isDarkSurface ? 'dark' : 'light'}-${size}`}
          src={primarySrc}
          onError={(e) => {
            if (e.currentTarget.src.endsWith(fallbackSrc)) {
              e.currentTarget.onerror = null;
              return;
            }
            e.currentTarget.onerror = null;
            e.currentTarget.src = fallbackSrc;
          }}
          alt="JOE STORE Logo"
          width={size === 'xl' ? 80 : 44}
          height={size === 'xl' ? 88 : 48}
          className={`w-full h-full object-contain transition-all duration-300 select-none pointer-events-none ${palette.shadow}`}
          loading="eager"
          {...({ fetchpriority: 'high' } as Record<string, string>)}
          decoding="async"
        />
      </div>

      {/* Typography side strictly in LTR & ALL-CAPS with Official Geometric Brand Font (Michroma) */}
      {variant !== 'icon-only' && (
        <div className="flex flex-col text-left" dir="ltr" style={{ direction: 'ltr', textAlign: 'left' }}>
          <div
            className="flex items-center gap-1.5 font-brand font-bold uppercase tracking-[0.06em] leading-none"
            dir="ltr"
            style={{ direction: 'ltr' }}
          >
            <span className={`${titleSize} ${palette.joe}`}>JOE</span>
            <span className={`${titleSize} ${palette.store}`}>STORE</span>
            <span
              className={`hidden sm:inline-block px-1.5 py-0.5 text-[9px] font-bold rounded font-cairo tracking-normal normal-case ${palette.badge}`}
            >
              {language === 'ar' ? 'جو ستور' : 'Mansoura'}
            </span>
          </div>

          {showSubtitle && (
            <p
              className={`hidden sm:flex text-[10px] font-cairo font-medium tracking-wide mt-1 items-center gap-1 ${palette.subtitle}`}
            >
              <span className={`w-1.5 h-1.5 rounded-full animate-pulse ${palette.dot}`} />
              <span>
                {language === 'ar'
                  ? 'موبايلات وإكسسوارات أصلية | المنصورة'
                  : 'Certified Phones & Genuine Accessories | Mansoura'}
              </span>
            </p>
          )}
        </div>
      )}
    </div>
  );
};
