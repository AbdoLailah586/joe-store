export type StoreThemeId =
  | 'monochrome_noir'
  | 'vanilla_espresso'
  | 'vanilla_espresso_gold'
  | 'royal_gold';

export const DEFAULT_STORE_THEME: StoreThemeId = 'royal_gold';

export interface StoreThemeMeta {
  id: StoreThemeId;
  order: number;
  name_ar: string;
  name_en: string;
  tagline_ar: string;
  tagline_en: string;
  description_ar: string;
  description_en: string;
  buttonStyle_ar: string;
  buttonStyle_en: string;
  swatches: [string, string, string];
  metaThemeColorLight: string;
  metaThemeColorDark: string;
  hasDarkFooter: boolean;
  logoLight: string;
  logoDark: string;
  logoWatermark: string;
  logoFallbackLight: string;
  logoFallbackDark: string;
}

export const STORE_THEMES: Record<StoreThemeId, StoreThemeMeta> = {
  monochrome_noir: {
    id: 'monochrome_noir',
    order: 1,
    name_ar: 'أسود × رصاصي × أبيض (ملمس الجلد الناعم)',
    name_en: 'Noir, Graphite & Pebble Leather',
    tagline_ar: 'فحمي متوازن · رصاصي معدني · ملمس جلد ماكرو متدرج الإضاءة',
    tagline_en: 'Graphite Charcoal · Steel Gray · Tapered Macro Grain',
    description_ar:
      'ثيم متوازن بين الأسود والأبيض مع درجات الرصاصي المريحة وملمس جلدي ونسيج ماكرو دقيق يظهر بنعومة في مناطق الإضاءة ويتلاشى تدريجياً.',
    description_en:
      'Balanced monochrome architecture blending charcoal, steel gray, and pearl white with subtle pebbled leather & macro weave grain that emerges under soft spotlight gradients.',
    buttonStyle_ar: 'أزرار فحمية وفضية بملمس سوفت تاتش ولمعة Spot-UV',
    buttonStyle_en: 'Soft-touch Graphite buttons with Spot-UV gloss sweep',
    swatches: ['#252831', '#6b707d', '#e8eaef'],
    metaThemeColorLight: '#252831',
    metaThemeColorDark: '#14151a',
    hasDarkFooter: true,
    logoLight: '/logos/logo-noir-dark-mark.webp',
    logoDark: '/logos/logo-noir-light-mark.webp',
    logoWatermark: '/logos/logo-noir-dark-mark.webp',
    logoFallbackLight: '/logos/logo-noir-dark-mark.png',
    logoFallbackDark: '/logos/logo-noir-light-mark.png',
  },
  vanilla_espresso: {
    id: 'vanilla_espresso',
    order: 2,
    name_ar: 'فانيلا لاتيه × بني',
    name_en: 'Vanilla Latte & Espresso',
    tagline_ar: 'فانيلا لاتيه كريمي · بني إسبريسو عميق',
    tagline_en: 'Creamy Vanilla Latte · Deep Espresso Brown',
    description_ar:
      'تناغم ثنائي دافئ وأنيق يجمع بين نعومة الفانيلا لاتيه الكريمية وفخامة البني الإسبريسو الداكن في الهيدر والفوتر والبطاقات.',
    description_en:
      'Warm two-tone pairing combining soft creamy Vanilla Latte surfaces with deep roasted Espresso brown headers, footers and tactile accents.',
    buttonStyle_ar: 'أزرار ناعمة مستديرة بلون الإسبريسو واللاتيه',
    buttonStyle_en: 'Soft-tactile rounded Espresso & Latte pill buttons',
    swatches: ['#4a2c20', '#f6efe6', '#d8c3ab'],
    metaThemeColorLight: '#f6efe6',
    metaThemeColorDark: '#1b110d',
    hasDarkFooter: true,
    logoLight: '/logos/logo-espresso-dark-mark.webp',
    logoDark: '/logos/logo-espresso-light-mark.webp',
    logoWatermark: '/logos/logo-espresso-dark-mark.webp',
    logoFallbackLight: '/logos/logo-espresso-dark-mark.png',
    logoFallbackDark: '/logos/logo-espresso-light-mark.png',
  },
  vanilla_espresso_gold: {
    id: 'vanilla_espresso_gold',
    order: 3,
    name_ar: 'فانيلا لاتيه × بني × جولد',
    name_en: 'Vanilla Latte, Espresso & Gold',
    tagline_ar: 'فانيلا لاتيه · بني إسبريسو · ذهب لامع 24K',
    tagline_en: 'Vanilla Latte · Espresso · Brushed 24K Gold',
    description_ar:
      'التناغم الثلاثي الفاخر: خلفية فانيلا لاتيه مع بني إسبريسو عميق وتطعيمات جولد معدنية لامعة للأزرار والشعار والإطارات.',
    description_en:
      'Tri-color royal signature: creamy Vanilla Latte canvas anchored by Espresso brown and elevated with brushed metallic Gold CTAs, rims and foil emblem.',
    buttonStyle_ar: 'أزرار ذهب معدني لامع بحواف إسبريسو',
    buttonStyle_en: 'Brushed metallic Gold gradient buttons with Espresso trim',
    swatches: ['#3b2318', '#f6efe6', '#d4af37'],
    metaThemeColorLight: '#3b2318',
    metaThemeColorDark: '#190f0b',
    hasDarkFooter: true,
    logoLight: '/logos/logo-espresso-gold-mark.webp',
    logoDark: '/logos/logo-espresso-gold-light-mark.webp',
    logoWatermark: '/logos/logo-espresso-gold-mark.webp',
    logoFallbackLight: '/logos/logo-espresso-gold-mark.png',
    logoFallbackDark: '/logos/logo-espresso-gold-light-mark.png',
  },
  royal_gold: {
    id: 'royal_gold',
    order: 4,
    name_ar: 'الثيم الأصلية للموقع (Original)',
    name_en: 'Original JOE Store',
    tagline_ar: 'الذهبي الملكي · الأبيض الدافئ · الأسود الكلاسيكي',
    tagline_en: 'Signature Gold · Warm Paper · Classic Slate',
    description_ar:
      'التصميم الأصلي الحالي لمتجر جو ستور بخلفيته الدافئة والأزرار البرتقالية والذهبية والفوتر الذهبي المميز.',
    description_en:
      'The original signature JOE Store storefront palette with warm editorial paper, slate accents and bright golden footer.',
    buttonStyle_ar: 'أزرار المتجر الأصلية الكلاسيكية',
    buttonStyle_en: 'Original storefront signature buttons',
    swatches: ['#d7542b', '#facc15', '#0f172a'],
    metaThemeColorLight: '#f8fafc',
    metaThemeColorDark: '#0f172a',
    hasDarkFooter: false,
    logoLight: '/logo-sm.webp?v=2',
    logoDark: '/logo-sm.webp?v=2',
    logoWatermark: '/logo-watermark-sm.webp?v=2',
    logoFallbackLight: '/logo.png?v=2',
    logoFallbackDark: '/logo.png?v=2',
  },
};

export const ORDERED_STORE_THEMES: StoreThemeMeta[] = Object.values(STORE_THEMES).sort(
  (a, b) => a.order - b.order
);

const VALID_THEME_IDS = new Set<string>(Object.keys(STORE_THEMES));

export function normalizeStoreTheme(value: unknown): StoreThemeId {
  if (typeof value === 'string') {
    const trimmed = value.trim();
    if (VALID_THEME_IDS.has(trimmed)) {
      return trimmed as StoreThemeId;
    }
  }
  return DEFAULT_STORE_THEME;
}

export function getStoreThemeMeta(value: unknown): StoreThemeMeta {
  return STORE_THEMES[normalizeStoreTheme(value)];
}

const THEME_PREVIEW_STORAGE_KEY = 'joe_theme_preview';

export function clearStoreThemePreview(): void {
  if (typeof window === 'undefined') return;
  try {
    window.sessionStorage?.removeItem(THEME_PREVIEW_STORAGE_KEY);
  } catch {
    // Ignore storage restrictions
  }
}

export function resolveEffectiveStoreTheme(configuredTheme: unknown): StoreThemeId {
  if (typeof window !== 'undefined') {
    try {
      const preview = new URLSearchParams(window.location.search).get('theme');
      const normalizedPreview = preview?.trim();
      if (normalizedPreview === 'reset' || normalizedPreview === 'clear') {
        window.sessionStorage?.removeItem(THEME_PREVIEW_STORAGE_KEY);
      } else if (normalizedPreview && VALID_THEME_IDS.has(normalizedPreview)) {
        try {
          window.sessionStorage?.setItem(THEME_PREVIEW_STORAGE_KEY, normalizedPreview);
        } catch {
          // Ignore session storage restrictions
        }
        return normalizedPreview as StoreThemeId;
      } else {
        try {
          const savedPreview = window.sessionStorage?.getItem(THEME_PREVIEW_STORAGE_KEY);
          if (savedPreview && VALID_THEME_IDS.has(savedPreview.trim())) {
            return savedPreview.trim() as StoreThemeId;
          }
        } catch {
          // Ignore session storage restrictions
        }
      }
    } catch {
      // Ignore malformed location search
    }
  }
  return normalizeStoreTheme(configuredTheme);
}
