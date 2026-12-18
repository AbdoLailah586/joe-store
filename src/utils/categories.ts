import type { CategoryKey, CustomCategory, Product } from '../types';

export interface ChargingSubSection {
  key: string;
  group: 'chargers' | 'cables';
  targetCategory: CategoryKey;
  ar: string;
  en: string;
  desc_ar: string;
  desc_en: string;
  image: string;
  keywords: RegExp;
}

export const STORE_CATEGORIES: CustomCategory[] = [
  // الهواتف (منفصلة لآيفون + زراير بوضوح)
  {
    key: 'iphones',
    name_ar: 'هواتف iPhone',
    name_en: 'iPhones',
    image: '/product-images/cat-iphone-16pm.jpg',
  },
  {
    key: 'feature_phones',
    name_ar: 'هواتف أزرار كلاسيكية',
    name_en: 'Feature Phones',
    image: '/product-images/cat-feature-phone-nokia.jpg',
  },
  // الشواحن والكابلات (أقسام منفصلة)
  {
    key: 'chargers',
    name_ar: 'شواحن جدارية وسريعة',
    name_en: 'Fast Wall Chargers',
    image: '/product-images/onmust-zolo-30w-studio.jpg',
  },
  {
    key: 'cables',
    name_ar: 'كابلات الشحن والداتا',
    name_en: 'Charging Cables',
    image: '/product-images/4eb8c59128f84c84a66cd390.webp',
  },
  {
    key: 'car_chargers',
    name_ar: 'شواحن سيارات',
    name_en: 'Car Chargers',
    image: '/product-images/b5e6d3bea2ecc40b6fd50a29.webp',
  },
  {
    key: 'wireless_chargers',
    name_ar: 'شواحن لاسلكية MagSafe',
    name_en: 'Wireless Chargers',
    image: '/product-images/cat-wireless-charger.jpg',
  },
  // السماعات والصوتيات (منفصلة لبلوتوث/إيربودز، هيدفون، وسلكية)
  {
    key: 'headsets',
    name_ar: 'سماعات لاسلكية وAirPods',
    name_en: 'Bluetooth Earbuds & Headsets',
    image: '/product-images/3c06d2c8e8216b7d3f06254a.webp',
  },
  {
    key: 'headphones',
    name_ar: 'سماعات رأس فوق الأذن',
    name_en: 'Over-Ear Headphones',
    image: '/product-images/f6427a20c128ea77c56bc426.webp',
  },
  {
    key: 'wired_earphones',
    name_ar: 'سماعات أذن سلكية',
    name_en: 'Wired Earphones',
    image: '/product-images/cat-wired-earphones.webp',
  },
  {
    key: 'retro_radios',
    name_ar: 'أجهزة راديو كلاسيكية',
    name_en: 'Retro & Classic Radios',
    image: '/product-images/cat-retro-radios.webp',
  },
  {
    key: 'smart_cameras',
    name_ar: 'كاميرات مراقبة ذكية',
    name_en: 'Smart Security Cameras',
    image: '/product-images/cat-smart-cameras.webp',
  },
  {
    key: 'memory_storage',
    name_ar: 'بطاقات ذاكرة وفلاشات',
    name_en: 'Memory Cards & Flash Drives',
    image: '/product-images/cat-memory-storage.webp',
  },
  {
    key: 'stylus_pens',
    name_ar: 'أقلام ذكية للأجهزة اللوحية',
    name_en: 'Stylus & Touch Pens',
    image: '/product-images/cat-stylus-pens.webp',
  },
  {
    key: 'incense_burners',
    name_ar: 'مباخر ذكية وإلكترونية',
    name_en: 'Smart Incense Burners',
    image: '/product-images/cat-incense-burners.webp',
  },
  {
    key: 'fans_lighting',
    name_ar: 'مراوح محمولة وإضاءة ليلية',
    name_en: 'Mini Fans & Night Lights',
    image: '/product-images/cat-fans-lighting.webp',
  },
  {
    key: 'accessories',
    name_ar: 'إكسسوارات متنوعة',
    name_en: 'Accessories',
    image: '/product-images/cat-accessories.webp',
  },
  // الساعات الذكية والباور بانك والجرابات
  {
    key: 'smartwatches',
    name_ar: 'ساعات ذكية',
    name_en: 'Smartwatches',
    image: '/product-images/cat-apple-watch-ultra.jpg',
  },
  {
    key: 'powerbanks',
    name_ar: 'بنوك طاقة (Power Bank)',
    name_en: 'Power Banks',
    image: '/product-images/15c3630cb4bb430b367edd7f.webp',
  },
  {
    key: 'cases_protection',
    name_ar: 'جرابات وحماية للهواتف',
    name_en: 'Cases & Covers',
    image: '/product-images/case-xinreeu-frosted-orange-ip17promax.jpg',
  },
  // إكسسوارات مقسمة لأقسام واضحة
  {
    key: 'screen_protectors',
    name_ar: 'واقيات شاشة وحماية عدسات',
    name_en: 'Screen & Lens Guards',
    image: '/product-images/a792cefeb7c50327e00a5792.png',
  },
  {
    key: 'smart_rings',
    name_ar: 'خواتم التسبيح الذكية',
    name_en: 'Smart Tasbih Rings',
    image: '/product-images/tasbih-beiqi-s7pro-studio.png',
  },
  {
    key: 'holders_stands',
    name_ar: 'حوامل للهواتف والتصوير',
    name_en: 'Holders & Stands',
    image: '/product-images/1eb83468cd59fda0e5a9ca9a.webp',
  },
  {
    key: 'straps_bands',
    name_ar: 'أساور وحماية الساعات',
    name_en: 'Watch Straps & Bumpers',
    image: '/product-images/strap-alpine-loop-titanium-ghook-4colors.jpg',
  },
  {
    key: 'photography_mics',
    name_ar: 'ميكروفونات ومعدات تصوير',
    name_en: 'Mics & Gimbals',
    image: '/product-images/m1-gimbal-stabilizer-studio.png',
  },
  {
    key: 'trackers',
    name_ar: 'أجهزة تتبع ذكية',
    name_en: 'Smart Trackers',
    image: '/product-images/world-tag-apple-findmy-studio.jpg',
  },
  {
    key: 'car_accessories',
    name_ar: 'مستلزمات وطوارئ السيارات',
    name_en: 'Car Accessories',
    image: '/product-images/earldom-js02-studio.png',
  },
  {
    key: 'speakers',
    name_ar: 'مكبرات صوت لاسلكية',
    name_en: 'Bluetooth Speakers',
    image: '/product-images/3af3d5bd2ec35679a678251e.webp',
  },
  {
    key: 'adapters',
    name_ar: 'محولات ووصلات OTG',
    name_en: 'Adapters & Hubs',
    image: '/product-images/4312cb7f98e9ef14a712461d.webp',
  },
  {
    key: 'printers',
    name_ar: 'طابعات محمولة',
    name_en: 'Portable Printers',
    image: '/product-images/fb-mini-thermal-printer-1.jpg',
  },
  {
    key: 'gaming',
    name_ar: 'أجهزة وإكسسوارات الألعاب',
    name_en: 'Gaming Consoles & Gear',
    image: '/product-images/fb-r36s-retro-console-1.jpg',
  },
];

export const CATEGORY_LABEL_MAP: Record<string, { ar: string; en: string }> = {
  all: { ar: 'جميع الأقسام', en: 'All Categories' },
  smartphones: { ar: 'الهواتف الذكية', en: 'Smartphones' },
  audio: { ar: 'سماعات وصوتيات', en: 'Audio & Earbuds' },
  chargers_cables: { ar: 'شواحن وكابلات', en: 'Chargers & Cables' },
  desktop_chargers: { ar: 'محطات شحن مكتبية', en: 'Desktop Charging Stations' },
  printers: { ar: 'طابعات محمولة وملحقاتها', en: 'Portable Printers' },
  gaming: { ar: 'أجهزة وإكسسوارات الألعاب', en: 'Gaming Consoles & Gear' },
  accessories: { ar: 'إكسسوارات متنوعة', en: 'Accessories' },
  ...Object.fromEntries(
    STORE_CATEGORIES.map((c) => [c.key, { ar: c.name_ar, en: c.name_en }])
  ),
};

export function getCategoryLabel(key: string, isAr: boolean): string {
  const entry = CATEGORY_LABEL_MAP[key];
  if (entry) return isAr ? entry.ar : entry.en;
  return key;
}

export const CHARGING_SUBSECTIONS: ChargingSubSection[] = [
  // Cables subsections
  {
    key: 'iphone_lightning',
    group: 'cables',
    targetCategory: 'cables',
    ar: 'كابلات iPhone (Lightning)',
    en: 'iPhone Lightning Cables',
    desc_ar: 'كابلات USB-C وUSB-A إلى Lightning شحن سريع PD',
    desc_en: 'USB-C & USB-A to Lightning PD Fast Charge',
    image: '/product-images/cat-cable-lightning.jpg',
    keywords: /lightning|لايتن|ايفون|آيفون|iphone/i,
  },
  {
    key: 'typec_to_typec',
    group: 'cables',
    targetCategory: 'cables',
    ar: 'كابلات USB-C إلى USB-C',
    en: 'Type-C to Type-C Cables',
    desc_ar: 'قدرات 60W و100W لهواتف iPhone الحديثة واللابتوب وأجهزة Android',
    desc_en: '60W / 100W PD cables for iPhone 15-17, Mac & Android',
    image: '/product-images/4eb8c59128f84c84a66cd390.webp',
    keywords: /type-c\s*(to|إلى)\s*type-c|c\s*to\s*c|100w|تايب سي إلى تايب سي/i,
  },
  {
    key: 'usba_to_typec',
    group: 'cables',
    targetCategory: 'cables',
    ar: 'كابلات USB-A إلى USB-C',
    en: 'USB-A to Type-C Cables',
    desc_ar: 'كابلات شحن سريع مضفرة ضد القطع مع نقل بيانات عالي السرعة',
    desc_en: 'Braided fast charging USB-A to USB-C cables',
    image: '/product-images/8e0a1e7f57c1dd5cc349b355.webp',
    keywords: /usb-a|usb to type-c|66w|تايب سي/i,
  },
  {
    key: 'micro_usb',
    group: 'cables',
    targetCategory: 'cables',
    ar: 'كابلات Micro-USB',
    en: 'Micro-USB Cables',
    desc_ar: 'كابلات أصلية متينة للشحن اليومي والأجهزة المتوافقة',
    desc_en: 'Durable Micro-USB data & charging cables',
    image: '/product-images/271c81425e45f9f1b42b278a.webp',
    keywords: /micro|مايكرو/i,
  },
  {
    key: 'multi_3in1',
    group: 'cables',
    targetCategory: 'cables',
    ar: 'كابلات 3×1 متعددة وAUX',
    en: '3-in-1 Multi & AUX Cables',
    desc_ar: 'كابل واحد يدعم Lightning وType-C وMicro معاً + كابلات صوت',
    desc_en: 'All-in-one multi-connector cables & audio AUX',
    image: '/product-images/4312cb7f98e9ef14a712461d.webp',
    keywords: /3\s*in\s*1|3×1|aux|متعدد|otg/i,
  },
  // Chargers subsections
  {
    key: 'wall_gan_fast',
    group: 'chargers',
    targetCategory: 'chargers',
    ar: 'شواحن جدارية فائقة السرعة (45W–67W GaN)',
    en: 'High-Power GaN Wall Chargers (45W–67W)',
    desc_ar: 'شحن ذكي بتقنية GaN منفذ أو منفذين لهواتف الفلاجشيب واللابتوب',
    desc_en: 'Single & dual port GaN III ultra-fast PD adapters',
    image: '/product-images/hunter-67w-gan-box.jpg',
    keywords: /45w|67w|ai gan|سوبر فاست/i,
  },
  {
    key: 'mini_20w_30w',
    group: 'chargers',
    targetCategory: 'chargers',
    ar: 'شواحن مدمجة سريعة (20W – 30W PD)',
    en: 'Compact Mini Chargers (20W–30W)',
    desc_ar: 'أحجام مدمجة للشحن الآمن والسريع لهواتف iPhone وSamsung',
    desc_en: 'Ultra-compact PD 20W, 25W & 30W travel adapters',
    image: '/product-images/onmust-zolo-30w-studio.jpg',
    keywords: /20w|25w|30w|mini|ميني|zolo/i,
  },
  {
    key: 'car_pd',
    group: 'chargers',
    targetCategory: 'car_chargers',
    ar: 'شواحن سيارات سريعة (PD + QC3.0)',
    en: 'Fast Car Chargers',
    desc_ar: 'منافذ مزدوجة وشحن سريع داخل السيارة لجميع الهواتف',
    desc_en: 'Dual-port PD & Quick Charge car adapters',
    image: '/product-images/b5e6d3bea2ecc40b6fd50a29.webp',
    keywords: /car|سيارة|سيارات|qc3\.?0/i,
  },
  {
    key: 'wireless_qi',
    group: 'chargers',
    targetCategory: 'wireless_chargers',
    ar: 'شواحن لاسلكية MagSafe & Qi',
    en: 'MagSafe & Qi Wireless Chargers',
    desc_ar: 'قواعد شحن مغناطيسية ولاسلكية سريعة 15 واط بدون سلك',
    desc_en: '15W Magnetic MagSafe & Qi wireless pads',
    image: '/product-images/cat-wireless-charger.jpg',
    keywords: /wireless|magsafe|qi|لاسلكي|مغناطيسي/i,
  },
  {
    key: 'desktop_stations',
    group: 'chargers',
    targetCategory: 'chargers',
    ar: 'مشتركات ومنصات شحن متعددة المنافذ',
    en: 'Multi-Port Charging Hubs',
    desc_ar: 'تشحن أكتر من موبايل وتابلت في نفس الوقت بكفاءة عالية',
    desc_en: 'Multi-port hubs & desktop charging adapters',
    image: '/product-images/banner-hunter-charging-series.jpg',
    keywords: /dual|منفذي|مزدوج|مكتبي|منصة/i,
  },
];

const CHARGING_CATEGORY_KEYS = new Set<string>([
  'chargers_cables',
  'chargers',
  'cables',
  'car_chargers',
  'wireless_chargers',
  'desktop_chargers',
]);

export const isChargingCategory = (category: string): boolean => CHARGING_CATEGORY_KEYS.has(category);

const GROUP_CHILDREN: Record<string, string[]> = {
  chargers_cables: ['chargers_cables', 'chargers', 'cables', 'car_chargers', 'wireless_chargers', 'desktop_chargers', 'adapters'],
  smartphones: ['smartphones', 'iphones', 'feature_phones'],
  audio: ['audio', 'headsets', 'headphones', 'wired_earphones', 'photography_mics', 'speakers', 'retro_radios'],
  accessories: [
    'accessories',
    'screen_protectors',
    'smart_rings',
    'holders_stands',
    'straps_bands',
    'trackers',
    'car_accessories',
    'photography_mics',
    'adapters',
  ],
};

export function productMatchesCategory(product: Product, category: CategoryKey): boolean {
  if (!category || category === 'all') return true;
  if (product.category === category) return true;
  const children = GROUP_CHILDREN[category];
  if (children) return children.includes(product.category);
  return false;
}

export function countProductsInCategory(products: Product[], category: CategoryKey): number {
  return products.filter((p) => p.is_active !== false && productMatchesCategory(p, category)).length;
}

export function productMatchesSubsection(product: Product, subKey: string): boolean {
  const sub = CHARGING_SUBSECTIONS.find((s) => s.key === subKey);
  if (!sub) return true;
  const text = `${product.name_ar} ${product.name_en} ${product.brand} ${product.description_ar || ''} ${Object.values(product.specs || {}).join(' ')}`;
  if (product.category === sub.targetCategory && sub.keywords.test(text)) return true;
  if (productMatchesCategory(product, 'chargers_cables') && sub.keywords.test(text)) return true;
  return product.category === sub.targetCategory && sub.targetCategory !== 'cables' && sub.targetCategory !== 'chargers';
}

export interface CaseDeviceBrandOption {
  key: string;
  ar: string;
  en: string;
  keywords: RegExp;
}

export const CASE_DEVICE_BRANDS: CaseDeviceBrandOption[] = [
  { key: 'iphone', ar: 'iPhone', en: 'iPhone', keywords: /\biphone\b|آيفون|ايفون/i },
  { key: 'samsung', ar: 'Samsung', en: 'Samsung', keywords: /\bsamsung\b|\bgalaxy\b|سامسونج/i },
  { key: 'oppo', ar: 'OPPO', en: 'OPPO', keywords: /\boppo\b|\breno\b|أوبو|اوبو/i },
  { key: 'xiaomi', ar: 'Xiaomi / Redmi', en: 'Xiaomi Redmi', keywords: /\bxiaomi\b|\bredmi\b|\bpoco\b|شاومي|ريدمي|بوكو/i },
  { key: 'realme', ar: 'Realme', en: 'Realme', keywords: /\brealme\b|ريلمي/i },
  { key: 'honor', ar: 'HONOR', en: 'HONOR', keywords: /\bhonor\b|هونر/i },
  { key: 'vivo', ar: 'Vivo', en: 'Vivo', keywords: /\bvivo\b|فيفو/i },
  { key: 'infinix', ar: 'Infinix', en: 'Infinix', keywords: /\binfinix\b|انفنكس/i },
];

export function normalizeCaseModelName(rawModel: string): string {
  const cleaned = rawModel
    .replace(/^Apple\s+/i, '')
    .replace(/\s*\(Camera Plateau(?:\s+Edition)?\)/gi, '')
    .trim();
  if (/^iPhone\s*8\s*\/\s*7$/i.test(cleaned)) return 'iPhone 7 / 8';
  if (/^iPhone\s*6s\s*\/\s*6$/i.test(cleaned)) return 'iPhone 6 / 6s';
  if (/^iPhone\s*6s\s*Plus\s*\/\s*6\s*Plus$/i.test(cleaned)) return 'iPhone 6 Plus / 6s Plus';
  return cleaned;
}

export function getCaseDeviceBrand(product: Product): string {
  const explicitBrand = String(
    product.specs?.['ماركة الهاتف'] ||
    product.specs_en?.['Phone Brand'] ||
    product.specs_en?.['Brand'] ||
    ''
  );
  const compatModel = String(
    product.specs?.['الموديل المتوافق'] ||
    product.specs?.['التوافق'] ||
    product.specs_en?.['Compatible Model'] ||
    product.specs_en?.['Compatibility'] ||
    ''
  );
  const text = `${explicitBrand} ${compatModel} ${product.name_en} ${product.name_ar}`;
  for (const option of CASE_DEVICE_BRANDS) {
    if (option.keywords.test(text)) return option.key;
  }
  return 'other';
}

export function getCaseDeviceModel(product: Product): string {
  const direct = String(product.specs?.['الموديل المتوافق'] || product.specs_en?.['Compatible Model'] || '').trim();
  if (direct && direct.length <= 50 && !/^متوفر/.test(direct)) {
    return normalizeCaseModelName(direct);
  }
  const compat = String(product.specs?.['التوافق'] || product.specs_en?.['Compatibility'] || '').trim();
  if (compat && compat.length <= 50 && !/^متوفر/.test(compat)) {
    return normalizeCaseModelName(compat);
  }
  const dashMatch = (product.name_en || '').match(/\s+-\s+(.+)$/);
  if (dashMatch) {
    return normalizeCaseModelName(dashMatch[1]);
  }
  return '';
}

export function productMatchesCaseFilter(product: Product, deviceBrand: string, deviceModel: string): boolean {
  if (deviceBrand && deviceBrand !== 'all' && getCaseDeviceBrand(product) !== deviceBrand) {
    return false;
  }
  if (deviceModel && deviceModel !== 'all' && getCaseDeviceModel(product) !== deviceModel) {
    return false;
  }
  return true;
}
