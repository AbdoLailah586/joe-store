import React, { useState } from "react";
import {
  ArrowUp,
  MapPin,
  Phone,
  Mail,
  Clock,
  Download,
  ShieldCheck,
} from "lucide-react";
import { useStore } from "../context/StoreContext";
import { useLanguage } from "../context/LanguageContext";
import { JoeStoreLogo } from "./JoeStoreLogo";
import { PolicyModal, PolicyType } from "./PolicyModal";
import { SocialIconLinks } from "./SocialIcons";
import { InstallAppButton } from "./PwaControls";
import { CategoryKey } from "../types";
import { getStoreThemeMeta, resolveEffectiveStoreTheme } from "../utils/storeThemes";

export const Footer: React.FC = () => {
  const { navigate, settings } = useStore();
  const { language } = useLanguage();
  const ar = language === "ar";
  const themeMeta = getStoreThemeMeta(resolveEffectiveStoreTheme(settings.active_theme));
  const [policy, setPolicy] = useState<PolicyType>(null);
  const branchMapsUrl =
    settings.store_maps_url || "https://maps.app.goo.gl/3zBufAuroNUgESUF8";
  const contactEmail =
    String(settings.store_email || "").trim() || "abdolailah586@gmail.com";
  const categories: [CategoryKey, string, string][] = [
    ["iphones", "هواتف iPhone", "iPhones"],
    ["feature_phones", "هواتف أزرار كلاسيكية", "Feature Phones"],
    ["chargers", "شواحن سريعة", "Fast Chargers"],
    ["cables", "كابلات الشحن", "Charging Cables"],
    ["headsets", "سماعات لاسلكية وAirPods", "Bluetooth Earbuds"],
    ["headphones", "سماعات رأس فوق الأذن", "Over-Ear Headphones"],
    ["wired_earphones", "سماعات أذن سلكية", "Wired Earphones"],
    ["retro_radios", "أجهزة راديو كلاسيكية", "Retro Radios"],
    ["smartwatches", "ساعات ذكية", "Smartwatches"],
    ["powerbanks", "بنوك طاقة (Power Bank)", "Power banks"],
    ["cases_protection", "جرابات وحماية للهواتف", "Cases & protection"],
  ];
  const policies: [PolicyType, string, string][] = [
    ["warranty", "الضمان والاستبدال", "Warranty & returns"],
    ["shipping", "الشحن والتوصيل", "Shipping & delivery"],
    ["privacy", "سياسة الخصوصية", "Privacy policy"],
    ["terms", "الشروط والأحكام", "Terms & conditions"],
  ];
  return (
    <>
      <footer className="joe-footer">
        <div className="joe-container joe-footer-install">
          <div>
            <span className="joe-eyebrow">
              <Download size={15} />
              {ar ? "جو ستور معاك في كل وقت" : "TAKE JOE STORE WITH YOU"}
            </span>
            <p>
              {ar
                ? "ثبّت المتجر كأيقونة سريعة للوصول لمنتجاتك المفضلة وعروض جو ستور."
                : "Install the store for quick access to your favorite products and offers."}
            </p>
          </div>
          <InstallAppButton />
        </div>
        <div className="joe-container joe-footer-main">
          <div className="joe-footer-about">
            <JoeStoreLogo
              size="lg"
              showSubtitle={false}
              tone={themeMeta.hasDarkFooter ? "on-dark" : "on-yellow"}
            />
            <p>
              {ar
                ? "تفاصيل صغيرة بتعمل فرق كبير في يومك. موبايلات، صوتيات، وإكسسوارات… اختار اللي يناسبك من JOE Store."
                : "Little things that make a big difference. Phones, audio and everyday accessories, picked your way at JOE Store."}
            </p>
            <SocialIconLinks />
          </div>
          <div className="joe-footer-links">
            <h2>{ar ? "اكتشف التشكيلة" : "Explore the collection"}</h2>
            {categories.map(([category, a, en]) => (
              <button
                key={category}
                onClick={() =>
                  navigate("catalog", undefined, { category, search: "" })
                }
              >
                {ar ? a : en}
              </button>
            ))}
          </div>
          <div className="joe-footer-links">
            <h2>{ar ? "معاك في كل خطوة" : "Here to help"}</h2>
            <button onClick={() => setPolicy("warranty")}>
              {ar ? "الضمان والاستبدال" : "Warranty & returns"}
            </button>
            <button onClick={() => navigate("shipping")}>
              {ar ? "سياسة الشحن والتوصيل" : "Shipping policy"}
            </button>
            <button onClick={() => navigate("refund")}>
              {ar ? "سياسة الاسترجاع" : "Return policy"}
            </button>
            <button onClick={() => navigate("privacy")}>
              {ar ? "سياسة الخصوصية" : "Privacy policy"}
            </button>
            <button onClick={() => navigate("terms")}>
              {ar ? "الشروط والأحكام" : "Terms & conditions"}
            </button>
            <button onClick={() => navigate("track-order")}>
              {ar ? "تتبع طلبك" : "Track your order"}
            </button>
            <button onClick={() => navigate("help")}>
              {ar ? "المساعدة والأسئلة" : "Help & questions"}
            </button>
          </div>
          <div className="joe-footer-contact">
            <h2>{ar ? "نوّرنا في المنصورة" : "Visit us in Mansoura"}</h2>
            <a href={branchMapsUrl} target="_blank" rel="noopener noreferrer">
              <MapPin size={16} />
              <span>{ar ? settings.store_address_ar : settings.store_address_en}</span>
            </a>
            <a href={`tel:${settings.store_phone}`}>
              <Phone size={16} />
              <span dir="ltr">{settings.store_phone}</span>
            </a>
            <a href={`mailto:${contactEmail}`}>
              <Mail size={16} />
              <span dir="ltr" className="break-all">{contactEmail}</span>
            </a>
            <p>
              <Clock size={16} />
              {ar ? settings.working_hours_ar : settings.working_hours_en}
            </p>
            <span className="joe-footer-payment">
              <ShieldCheck size={15} />
              {ar
                ? "فيزا / ماستركارد / ميزة / محافظ إلكترونية (Paymob)"
                : "Visa / Mastercard / Meeza / E-Wallets (Paymob)"}
            </span>
          </div>
        </div>
        <div className="joe-container joe-footer-bottom">
          <span>
            © {new Date().getFullYear()} JOE STORE.{" "}
            {ar ? "كل الحقوق محفوظة." : "All rights reserved."}
            {settings.commercial_register ? (ar ? ` • س.ت: ${settings.commercial_register}` : ` • CR: ${settings.commercial_register}`) : ""}
            {settings.tax_id ? (ar ? ` • ب.ض: ${settings.tax_id}` : ` • Tax ID: ${settings.tax_id}`) : ""}
          </span>
          <span className="joe-footer-signature" dir="ltr">
            GOOD TECH. GOOD MOOD.
          </span>
          <button
            onClick={() =>
              window.scrollTo({
                top: 0,
                behavior: window.matchMedia("(prefers-reduced-motion: reduce)")
                  .matches
                  ? "auto"
                  : "smooth",
              })
            }
          >
            {ar ? "لفوق تاني" : "Back to top"}
            <ArrowUp size={15} />
          </button>
        </div>
      </footer>
      <PolicyModal policy={policy} onClose={() => setPolicy(null)} />
    </>
  );
};
