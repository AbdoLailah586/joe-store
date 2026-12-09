import React from 'react';
import { useLanguage } from '../context/LanguageContext';

interface LogoProps {
  className?: string;
  size?: 'sm' | 'md' | 'lg' | 'xl';
  showSubtitle?: boolean;
  variant?: 'full' | 'icon-only' | 'horizontal';
  tone?: 'default' | 'on-yellow' | 'on-dark';
}

export const JoeStoreLogo: React.FC<LogoProps> = ({
  className = '',
  size = 'md',
  showSubtitle = true,
  variant = 'horizontal',
  tone = 'default',
}) => {
  const { language } = useLanguage();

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

  const isOnYellow = tone === 'on-yellow';
  const isOnDark = tone === 'on-dark';

  return (
    <div className={`flex items-center gap-2.5 sm:gap-3 select-none ${className}`}>
      {/* Official PSD Golden Logo Mark */}
      <div
        className={`relative flex-shrink-0 ${iconDimensions} transition-transform duration-300 hover:scale-105 group ${
          isOnYellow
            ? 'rounded-xl bg-slate-950 p-1.5 shadow-md ring-1 ring-slate-900/20'
            : ''
        }`}
      >
        {!isOnYellow && (
          <div className="absolute inset-0 bg-amber-500/20 blur-md rounded-2xl -z-10 group-hover:bg-amber-400/35 transition-all scale-110" />
        )}

        <img
          src={size === 'xl' ? '/logo.webp?v=2' : '/logo-sm.webp?v=2'}
          onError={(e) => {
            e.currentTarget.onerror = null;
            e.currentTarget.src = '/logo.png?v=2';
          }}
          alt="JOE STORE Logo"
          width={size === 'xl' ? 80 : 44}
          height={size === 'xl' ? 88 : 48}
          className={`w-full h-full object-contain transition-all duration-300 select-none pointer-events-none ${
            isOnYellow
              ? 'drop-shadow-[0_2px_6px_rgba(251,191,36,0.45)]'
              : 'drop-shadow-[0_3px_10px_rgba(217,119,6,0.3)]'
          }`}
          loading="eager"
          {...({ fetchpriority: "high" } as Record<string, string>)}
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
            <span
              className={`${titleSize} ${
                isOnYellow
                  ? 'text-slate-950'
                  : isOnDark
                    ? 'bg-gradient-to-r from-amber-200 via-amber-400 to-amber-200 bg-clip-text text-transparent'
                    : 'bg-gradient-to-r from-amber-700 via-amber-500 to-amber-700 bg-clip-text text-transparent'
              }`}
            >
              JOE
            </span>
            <span
              className={`${titleSize} ${
                isOnYellow
                  ? 'text-slate-900'
                  : isOnDark
                    ? 'text-white'
                    : 'text-slate-900 dark:text-white'
              }`}
            >
              STORE
            </span>
            <span
              className={`hidden sm:inline-block px-1.5 py-0.5 text-[9px] font-bold rounded font-cairo tracking-normal normal-case ${
                isOnYellow
                  ? 'bg-slate-950 text-amber-300 border border-slate-900'
                  : 'bg-amber-500/15 text-amber-800 border border-amber-500/30'
              }`}
            >
              {language === 'ar' ? 'جو ستور' : 'Mansoura'}
            </span>
          </div>

          {showSubtitle && (
            <p
              className={`hidden sm:flex text-[10px] font-cairo font-medium tracking-wide mt-1 items-center gap-1 ${
                isOnYellow ? 'text-slate-900/80' : 'text-slate-500'
              }`}
            >
              <span className="w-1.5 h-1.5 rounded-full bg-emerald-700 animate-pulse" />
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
