// Auto-synced from Universal-Bilingual-NLP-E-Commerce-Search-Engine (resources/bilingual_lexicon.json)
import { normalizeArabic, normalizeText } from './preprocessing.js';

export interface BilingualLexiconData {
  description: string;
  synonym_groups: string[][];
  phrase_ar_to_en: Record<string, string>;
  word_en_to_ar: Record<string, string>;
  catalog_typo_fixes: Record<string, string>;
}

export const DEFAULT_BILINGUAL_LEXICON: BilingualLexiconData = {
  "description": "General domain-agnostic Arabic (Egyptian/MSA) <-> English commerce & linguistic bridge (similar to a bilingual WordNet/synset resource, containing no store-specific catalog items).",
  "synonym_groups": [
    [
      "ai",
      "artificial intelligence",
      "ذكاء اصطناعي",
      "الذكاء الاصطناعي",
      "ذكاء",
      "مساعد ذكي",
      "gpt",
      "llm"
    ],
    [
      "smartphone",
      "smartphones",
      "mobile",
      "phone",
      "phones",
      "cellphone",
      "موبايل",
      "موبايلات",
      "تلفون",
      "تليفون",
      "تلفونات",
      "جوال",
      "جوالات",
      "هاتف",
      "هاتف ذكي",
      "هواتف"
    ],
    [
      "headphones",
      "headset",
      "headsets",
      "earbuds",
      "earphones",
      "airpods",
      "tws",
      "سماعة",
      "سماعه",
      "سماعات",
      "هيدفون",
      "هيدسيت",
      "ايربودز",
      "بودز",
      "اوديو",
      "صوتيات"
    ],
    [
      "speaker",
      "speakers",
      "سبيكر",
      "مكبر صوت",
      "صب"
    ],
    [
      "charger",
      "chargers",
      "adapter",
      "charging adapter",
      "شاحن",
      "شواحن",
      "ادابتر",
      "راس شاحن",
      "رأس شاحن",
      "شحن"
    ],
    [
      "wireless charger",
      "magsafe",
      "شاحن لاسلكي",
      "شواحن لاسلكية",
      "ماج سيف"
    ],
    [
      "car charger",
      "شاحن سيارة",
      "شواحن سيارات",
      "شاحن عربية"
    ],
    [
      "cable",
      "cables",
      "cord",
      "usb",
      "type c",
      "type-c",
      "lightning",
      "كابل",
      "كابلات",
      "كبل",
      "سلك",
      "وصلة",
      "وصله",
      "تايب سي"
    ],
    [
      "power bank",
      "powerbank",
      "portable charger",
      "باور بانك",
      "باوربانك",
      "بنك طاقة",
      "شاحن متنقل",
      "بطارية خارجية"
    ],
    [
      "case",
      "cases",
      "cover",
      "covers",
      "bumper",
      "جراب",
      "جرابات",
      "كفر",
      "كفرات",
      "حافظة",
      "حافظه",
      "غطاء"
    ],
    [
      "screen protector",
      "tempered glass",
      "glass guard",
      "lens guard",
      "واقي شاشة",
      "اسكرينة",
      "اسكرينه",
      "سكرينة",
      "سكرينه",
      "حماية شاشة",
      "لزقة شاشة",
      "نانو",
      "برايفسي",
      "privacy"
    ],
    [
      "smartwatch",
      "smartwatches",
      "smart watch",
      "watch",
      "band",
      "strap",
      "ساعة ذكية",
      "ساعه ذكيه",
      "ساعات ذكية",
      "ساعة",
      "ساعات",
      "سمارت واتش",
      "استراب",
      "سوار"
    ],
    [
      "smart ring",
      "ring",
      "خاتم",
      "خاتم ذكي",
      "خاتم تسبيح",
      "خواتم التسبيح"
    ],
    [
      "holder",
      "stand",
      "mount",
      "tripod",
      "selfie",
      "حامل",
      "ستاند",
      "هولدر",
      "ترايبود",
      "سيلفي"
    ],
    [
      "microphone",
      "mic",
      "مايك",
      "ميكروفون",
      "مايكروفون"
    ],
    [
      "printer",
      "thermal printer",
      "طابعة",
      "طابعه",
      "برنتر",
      "طابعة حرارية"
    ],
    [
      "power strip",
      "extension cord",
      "مشترك",
      "مشترك كهرباء",
      "توصيلة كهرباء"
    ],
    [
      "ejector pin",
      "sim pin",
      "دبوس",
      "دبوس شريحة"
    ],
    [
      "finger sleeves",
      "gaming sleeves",
      "صوابع",
      "صوابع بابجي",
      "جوانتي قيمنج"
    ],
    [
      "gaming",
      "games",
      "game",
      "pubg",
      "العاب",
      "ألعاب",
      "جيمنج",
      "قيمنج",
      "بابجي",
      "ببجي"
    ],
    [
      "camera",
      "photography",
      "كاميرا",
      "تصوير"
    ],
    [
      "car",
      "automotive",
      "سيارة",
      "سياره",
      "عربية",
      "عربيه",
      "سيارات"
    ],
    [
      "design",
      "graphic",
      "graphics",
      "photo editing",
      "ui",
      "ux",
      "تصميم",
      "جرافيك",
      "تصاميم",
      "تعديل صور",
      "ابداع"
    ],
    [
      "video",
      "video editing",
      "montage",
      "4k",
      "فيديو",
      "مونتاج",
      "تحرير فيديو",
      "تصميم فيديو"
    ],
    [
      "entertainment",
      "streaming",
      "movies",
      "series",
      "cinema",
      "tv",
      "ترفيه",
      "مشاهدة",
      "افلام",
      "أفلام",
      "مسلسلات",
      "سينما",
      "ستريمنج"
    ],
    [
      "productivity",
      "office",
      "cloud",
      "storage",
      "pdf",
      "انتاجية",
      "إنتاجية",
      "اوفيس",
      "أوفيس",
      "مكتبي",
      "ملفات",
      "تخزين سحابي"
    ],
    [
      "marketing",
      "business",
      "sales",
      "ads",
      "database",
      "contacts",
      "تسويق",
      "بيزنس",
      "مبيعات",
      "اعلانات",
      "حملات",
      "ارقام",
      "داتا"
    ],
    [
      "subscription",
      "subscriptions",
      "membership",
      "account",
      "plan",
      "license",
      "اشتراك",
      "اشتراكات",
      "حساب",
      "حسابات",
      "تفعيل",
      "عضوية",
      "باقة"
    ],
    [
      "bundle",
      "bundles",
      "package",
      "pack",
      "combo",
      "باقة",
      "باقات",
      "حزمة",
      "باكدج",
      "مجموعة"
    ],
    [
      "course",
      "courses",
      "training",
      "education",
      "edu",
      "student",
      "academic",
      "كورس",
      "كورسات",
      "دورة",
      "دورات",
      "تدريب",
      "تعليم",
      "تعليمي",
      "دراسة",
      "دراسي",
      "دراسية",
      "طالب",
      "طلاب",
      "اكاديمي"
    ],
    [
      "laptop",
      "computer",
      "pc",
      "notebook",
      "لابتوب",
      "لاب توب",
      "كمبيوتر",
      "حاسوب"
    ],
    [
      "accessories",
      "accessory",
      "اكسسوار",
      "اكسسوارات",
      "إكسسوار",
      "إكسسوارات",
      "ملحق",
      "ملحقات"
    ],
    [
      "fast charging",
      "quick charge",
      "super fast",
      "fast",
      "pd",
      "شحن سريع",
      "سريع"
    ],
    [
      "wireless",
      "bluetooth",
      "tws",
      "لاسلكي",
      "لاسلكية",
      "وايرلس",
      "بلوتوث"
    ],
    [
      "original",
      "official",
      "genuine",
      "authentic",
      "اصلي",
      "أصلي",
      "اوريجينال",
      "رسمي",
      "مضمون"
    ],
    [
      "brand new",
      "new",
      "sealed",
      "جديد",
      "متبرشم"
    ],
    [
      "used",
      "mint",
      "refurbished",
      "مستعمل",
      "كسر زيرو"
    ],
    [
      "month",
      "months",
      "monthly",
      "شهر",
      "شهري",
      "شهور",
      "اشهر"
    ],
    [
      "year",
      "years",
      "yearly",
      "annual",
      "سنة",
      "سنه",
      "سنوي",
      "سنوات",
      "سنين"
    ],
    [
      "lifetime",
      "permanent",
      "مدى الحياة",
      "دائم"
    ],
    [
      "warranty",
      "guarantee",
      "ضمان",
      "كفالة"
    ],
    [
      "black",
      "اسود",
      "أسود"
    ],
    [
      "white",
      "ابيض",
      "أبيض"
    ],
    [
      "blue",
      "ازرق",
      "أزرق"
    ],
    [
      "red",
      "احمر",
      "أحمر"
    ],
    [
      "green",
      "اخضر",
      "أخضر",
      "زيتي"
    ],
    [
      "gold",
      "ذهبي"
    ],
    [
      "silver",
      "فضي"
    ],
    [
      "pink",
      "بينك",
      "وردي"
    ]
  ],
  "phrase_ar_to_en": {
    "هاتف ذكي": "smartphone",
    "هاتف": "phone",
    "موبايل": "mobile phone",
    "تلفون": "phone",
    "سماعة اذن لاسلكية": "wireless earbuds",
    "سماعة أذن لاسلكية": "wireless earbuds",
    "سماعة بلوتوث": "bluetooth headphones",
    "سماعة هيدسيت": "headset",
    "سماعة هيدفون": "headphones",
    "سماعة": "headphones",
    "سماعات": "headphones",
    "واقي شاشة": "screen protector",
    "حماية شاشة": "screen protector",
    "اسكرينة": "screen protector",
    "جراب هاتف": "phone case",
    "جراب": "case",
    "كفر": "cover",
    "كابل شحن وتوصيل": "charging cable",
    "كابل شحن": "charging cable",
    "كابل": "cable",
    "شاحن حائط": "wall charger",
    "شاحن سيارة": "car charger",
    "شاحن لاسلكي": "wireless charger",
    "شاحن سريع": "fast charger",
    "شاحن": "charger",
    "باور بانك": "power bank",
    "ساعة ذكية": "smartwatch",
    "ساعة": "watch",
    "خاتم ذكي": "smart ring",
    "خاتم": "ring",
    "حامل هاتف": "phone holder",
    "حامل": "holder",
    "مشترك كهرباء": "power strip",
    "مشترك": "power strip",
    "دبوس": "ejector pin",
    "صوابع بابجي": "pubg finger sleeves",
    "صوابع": "finger sleeves",
    "بابجي": "pubg",
    "ببجي": "pubg",
    "ملحق للالعاب": "gaming accessory",
    "ملحق للأجهزة": "device accessory",
    "طابعة حرارية": "thermal printer",
    "طابعة": "printer",
    "اشتراك": "subscription",
    "اشتراكات": "subscriptions",
    "حساب جاهز": "ready account",
    "حساب شخصي": "personal account",
    "حساب خاص": "private account",
    "حساب": "account",
    "باقة": "bundle package",
    "مجموعة": "bundle",
    "سنة دراسية": "academic year",
    "السنة الدراسية": "academic year",
    "تاجر": "merchant",
    "رقمي": "digital",
    "مشروع": "project",
    "ابدأ مشروعك": "launch your project",
    "عدة": "kit",
    "فريلانسر": "freelancer",
    "ذكاء اصطناعي": "artificial intelligence",
    "مساعدات الذكاء الاصطناعي": "ai assistants",
    "تصميم": "design",
    "مونتاج": "video editing",
    "فيديو": "video",
    "ترفيه": "entertainment",
    "انتاجية": "productivity",
    "اوفيس": "office",
    "تسويق": "marketing",
    "بيزنس": "business",
    "كورس": "course",
    "دورة": "course",
    "داتا": "database",
    "ارقام": "numbers",
    "أرقام": "numbers",
    "مصرية": "egyptian",
    "مصر": "egypt",
    "واتساب": "whatsapp",
    "سندر": "sender",
    "شهر واحد": "1 month",
    "شهرين": "2 months",
    "شهر": "month",
    "سنة": "year",
    "سنتين": "2 years",
    "مدى الحياة": "lifetime",
    "زائد": "plus",
    "مع": "with",
    "غزالة": "ghazala",
    "ملاكم": "boxer",
    "ضد الكسر": "anti-shatter",
    "شفاف": "clear",
    "سريع": "fast",
    "لاسلكي": "wireless",
    "لاسلكية": "wireless",
    "بلوتوث": "bluetooth",
    "أصلي": "original",
    "اصلي": "original",
    "مغناطيسي": "magnetic"
  },
  "word_en_to_ar": {
    "ai": "ذكاء اصطناعي",
    "assistant": "مساعد",
    "assistants": "مساعدات",
    "plus": "بلس",
    "pro": "برو",
    "max": "ماكس",
    "ultra": "الترا",
    "mini": "ميني",
    "super": "سوبر",
    "express": "اكسبريس",
    "edu": "تعليمي",
    "education": "تعليم",
    "premium": "بريميوم",
    "ready": "جاهز",
    "personal": "شخصي",
    "account": "حساب",
    "profiles": "ملفات",
    "subscription": "اشتراك",
    "bundle": "باقة",
    "package": "حزمة",
    "creative": "ابداعي",
    "cloud": "سحابي",
    "design": "تصميم",
    "video": "فيديو",
    "editing": "مونتاج",
    "entertainment": "ترفيه",
    "productivity": "انتاجية",
    "marketing": "تسويق",
    "business": "بيزنس",
    "sender": "مرسل",
    "bulk": "جماعي",
    "database": "قاعدة بيانات",
    "phone": "هاتف",
    "smartphone": "هاتف ذكي",
    "mobile": "موبايل",
    "numbers": "ارقام",
    "egypt": "مصر",
    "wireless": "لاسلكي",
    "earbuds": "سماعات اذن",
    "headphones": "سماعة راس",
    "headset": "سماعة",
    "charger": "شاحن",
    "charging": "شحن",
    "cable": "كابل",
    "wall": "حائط",
    "car": "سيارة",
    "power": "طاقة",
    "bank": "بانك",
    "case": "جراب",
    "cover": "غطاء",
    "screen": "شاشة",
    "protector": "واقي",
    "privacy": "خصوصية",
    "smartwatch": "ساعة ذكية",
    "watch": "ساعة",
    "holder": "حامل",
    "stand": "ستاند",
    "accessory": "ملحق",
    "gaming": "العاب",
    "strip": "مشترك",
    "printer": "طابعة",
    "microphone": "مايكروفون",
    "original": "اصلي",
    "fast": "سريع",
    "bluetooth": "بلوتوث",
    "month": "شهر",
    "months": "شهور",
    "year": "سنة",
    "years": "سنوات",
    "lifetime": "مدى الحياة",
    "course": "كورس",
    "courses": "كورسات"
  },
  "catalog_typo_fixes": {
    "andriod": "android",
    "androied": "android",
    "magesafe": "magsafe",
    "magsaf": "magsafe",
    "blutooth": "bluetooth",
    "bluetoth": "bluetooth",
    "wireles": "wireless",
    "wirless": "wireless",
    "samung": "samsung",
    "samsong": "samsung",
    "samsun": "samsung",
    "iphne": "iphone",
    "ihpone": "iphone",
    "netflx": "netflix",
    "netflex": "netflix",
    "chagpt": "chatgpt",
    "chatgtp": "chatgpt",
    "grog": "grok",
    "joryom": "joyroom",
    "joyrom": "joyroom",
    "orimo": "oraimo",
    "hawai": "huawei",
    "huawie": "huawei",
    "xiomi": "xiaomi",
    "xaomi": "xiaomi"
  }
};

export class BilingualLexicon {
  public readonly synonymGroups: string[][];
  public readonly phraseArToEn: Map<string, string> = new Map();
  public readonly wordEnToAr: Map<string, string> = new Map();
  public readonly catalogTypoFixes: Map<string, string> = new Map();
  public readonly tokenToGroup: Map<string, string[]> = new Map();
  public readonly phraseToGroup: Map<string, string[]> = new Map();
  public readonly enToArMap: Map<string, string> = new Map();

  constructor(source: BilingualLexiconData = DEFAULT_BILINGUAL_LEXICON) {
    this.synonymGroups = source.synonym_groups || [];

    for (const [k, v] of Object.entries(source.phrase_ar_to_en || {})) {
      const nk = normalizeArabic(k).toLowerCase();
      const nv = v.toLowerCase();
      this.phraseArToEn.set(nk, nv);
      if (!this.enToArMap.has(nv)) {
        this.enToArMap.set(nv, nk);
      }
    }

    for (const [k, v] of Object.entries(source.word_en_to_ar || {})) {
      const lk = k.toLowerCase();
      this.wordEnToAr.set(lk, v);
      this.enToArMap.set(lk, v);
    }

    for (const [k, v] of Object.entries(source.catalog_typo_fixes || {})) {
      this.catalogTypoFixes.set(k.toLowerCase(), v.toLowerCase());
    }

    for (const grp of this.synonymGroups) {
      const normGrp = grp
        .map((term) => normalizeText(term, false))
        .filter((term) => term.length > 0);
      for (const term of normGrp) {
        this.phraseToGroup.set(term, normGrp);
        if (!term.includes(' ')) {
          this.tokenToGroup.set(term, normGrp);
        }
      }
    }
  }
}
