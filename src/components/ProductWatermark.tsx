import React from 'react';
import { useOptionalStore } from '../context/StoreContext';
import { getStoreThemeMeta, resolveEffectiveStoreTheme } from '../utils/storeThemes';

interface ProductWatermarkProps {
  size?: 'xs' | 'sm' | 'md' | 'lg';
  className?: string;
}

const SIZE_CLASSES: Record<NonNullable<ProductWatermarkProps['size']>, string> = {
  xs: 'w-5 h-5 bottom-1 end-1 opacity-55',
  sm: 'w-8 h-8 sm:w-9 sm:h-9 bottom-1.5 end-1.5 opacity-50',
  md: 'w-11 h-11 sm:w-12 sm:h-12 bottom-2.5 end-2.5 opacity-50',
  lg: 'w-14 h-14 sm:w-16 sm:h-16 bottom-3 end-3 opacity-55',
};

/**
 * Displays the theme-matched JOE STORE emblem as a non-intrusive
 * copyright watermark on storefront product imagery.
 */
export const ProductWatermark: React.FC<ProductWatermarkProps> = ({
  size = 'sm',
  className = '',
}) => {
  const store = useOptionalStore();
  const meta = getStoreThemeMeta(resolveEffectiveStoreTheme(store?.settings?.active_theme));

  return (
    <span
      aria-hidden="true"
      data-testid="product-watermark"
      className={`pointer-events-none select-none absolute z-[3] flex items-center justify-center rounded-lg bg-white/55 backdrop-blur-[1px] p-0.5 shadow-xs ${SIZE_CLASSES[size]} ${className}`}
    >
      <img
        src={meta.logoWatermark}
        onError={(e) => {
          e.currentTarget.onerror = null;
          e.currentTarget.src = '/logo-watermark.png?v=2';
        }}
        alt=""
        width={36}
        height={38}
        draggable={false}
        loading="lazy"
        decoding="async"
        className="w-full h-full object-contain pointer-events-none select-none"
      />
    </span>
  );
};
