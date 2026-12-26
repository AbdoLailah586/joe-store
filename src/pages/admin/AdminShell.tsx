import React, { useEffect, useRef, useState } from 'react';
import { LayoutDashboard, Package, Layers, ShoppingBag, Users, UserX, Mail, Settings, Smartphone, Calculator, ClipboardList, TrendingUp, Tags, ShieldCheck, Wrench, ArrowUpRight, MessageCircle, Truck, Headset, Lock, Moon, Sun, Boxes, Shapes, Coins, Workflow, Globe, Bot, Search, X } from 'lucide-react';
import { JoeStoreLogo } from '../../components/JoeStoreLogo';
import { smartTextMatches } from '../../utils/nlpSearch';
import { normalizeAdminQuery, searchAdminDeepIndex, type AdminSearchEntry } from './adminSearchIndex';

export const adminSections = [
  ['overview', 'نظرة عامة', LayoutDashboard, 'الإدارة'], ['analytics', 'تحليلات المبيعات', TrendingUp, 'الإدارة'],
  ['products', 'المنتجات', Package, 'الكتالوج والمخزون'], ['scraped_catalog', 'كتالوج الويب سكرابينج', Globe, 'الكتالوج والمخزون'], ['inventory', 'المخزون والتقارير', Layers, 'الكتالوج والمخزون'],
  ['quality', 'مراجعة البيانات والصور', ShieldCheck, 'الكتالوج والمخزون'], ['stocktake', 'الجرد ومطابقة الكميات', ClipboardList, 'الكتالوج والمخزون'],
  ['reorder', 'خطة إعادة الطلب', TrendingUp, 'الكتالوج والمخزون'], ['suppliers', 'عروض الموردين', Boxes, 'الكتالوج والمخزون'],
  ['orders', 'الطلبات والمبيعات', ShoppingBag, 'العملاء والتواصل'],
  ['fulfillment', 'التجهيز والشحن', Truck, 'العملاء والتواصل'], ['support', 'الدعم الفني', Headset, 'العملاء والتواصل'],
  ['crm', 'العملاء والسلات', Users, 'العملاء والتواصل'], ['guests', 'زوار بدون حساب', UserX, 'العملاء والتواصل'], ['users', 'المستخدمون والصلاحيات', ShieldCheck, 'العملاء والتواصل'],
  ['emails', 'رسائل البريد', Mail, 'العملاء والتواصل'], ['whatsapp', 'إعدادات واتساب', MessageCircle, 'العملاء والتواصل'], ['ai_agent', 'مساعد المبيعات الذكي', Bot, 'العملاء والتواصل'],
  ['screens', 'فاحص الاسكرينات', Smartphone, 'أدوات المحل'], ['covers', 'دليل الكفرات', Shapes, 'أدوات المحل'], ['pricing', 'حاسبة التسعير والربح', Calculator, 'أدوات المحل'],
  ['labels', 'بطاقات الأسعار والطباعة', Tags, 'أدوات المحل'], ['tools', 'مركز الأدوات', Wrench, 'أدوات المحل'],
  ['points', 'نظام النقاط والمكافآت', Coins, 'الإعدادات'], ['sahl', 'ربط سهل الحقيقي (RPA)', Workflow, 'الإعدادات'], ['security', 'الأمان وسجل المراجعة', Lock, 'الإعدادات'], ['settings', 'المظهر وإعدادات المتجر', Settings, 'الإعدادات'],
] as const;

export type AdminSection = typeof adminSections[number][0];

export function initialAdminSection(): AdminSection {
  const value = typeof window !== 'undefined' ? new URLSearchParams(window.location.search).get('section') : '';
  return adminSections.some(([key]) => key === value) ? value as AdminSection : 'overview';
}

export const adminSectionsEn: Record<string, { title: string; group: string }> = {
  overview: { title: 'Overview', group: 'Management' },
  analytics: { title: 'Sales Analytics', group: 'Management' },
  products: { title: 'Products', group: 'Catalog & Stock' },
  scraped_catalog: { title: 'Web Scraping Catalog', group: 'Catalog & Stock' },
  inventory: { title: 'Inventory & Reports', group: 'Catalog & Stock' },
  quality: { title: 'Data & Image Review', group: 'Catalog & Stock' },
  stocktake: { title: 'Stocktake', group: 'Catalog & Stock' },
  reorder: { title: 'Reorder Plan', group: 'Catalog & Stock' },
  suppliers: { title: 'Supplier Quotes', group: 'Catalog & Stock' },
  orders: { title: 'Orders & Sales', group: 'Customers & Comms' },
  fulfillment: { title: 'Fulfillment & Shipping', group: 'Customers & Comms' },
  support: { title: 'Customer Support', group: 'Customers & Comms' },
  crm: { title: 'CRM & Carts', group: 'Customers & Comms' },
  guests: { title: 'Guest Visitors', group: 'Customers & Comms' },
  users: { title: 'Users & Permissions', group: 'Customers & Comms' },
  emails: { title: 'Email Templates', group: 'Customers & Comms' },
  whatsapp: { title: 'WhatsApp Settings', group: 'Customers & Comms' },
  ai_agent: { title: 'AI Sales Agent', group: 'Customers & Comms' },
  screens: { title: 'Screen Finder', group: 'Store Tools' },
  covers: { title: 'Cover Guide', group: 'Store Tools' },
  pricing: { title: 'Pricing Calculator', group: 'Store Tools' },
  labels: { title: 'Price Labels & Print', group: 'Store Tools' },
  tools: { title: 'Tools Center', group: 'Store Tools' },
  points: { title: 'Loyalty Points', group: 'Settings' },
  sahl: { title: 'Sahl Desktop Sync (RPA)', group: 'Settings' },
  security: { title: 'Security & Audit Log', group: 'Settings' },
  settings: { title: 'Theme & Store Settings', group: 'Settings' },
};

const DARK_KEY = 'joe_admin_dark_v1';

function findAndHighlightAdminTarget(root: HTMLElement | null, queryText: string): boolean {
  if (!root || !queryText) return false;
  const targetNorm = normalizeAdminQuery(queryText);
  if (!targetNorm) return false;

  const candidates = Array.from(
    root.querySelectorAll<HTMLElement>('h1, h2, h3, h4, label, legend, button, p, span')
  );
  // Prefer the deepest/most specific matching heading, label, or button
  let bestEl: HTMLElement | null = null;
  let bestScore = -1;
  for (const el of candidates) {
    const raw = (el.textContent || '').trim();
    if (!raw || raw.length > 220) continue;
    const norm = normalizeAdminQuery(raw);
    if (!norm.includes(targetNorm)) continue;
    const tag = el.tagName.toLowerCase();
    const tagBonus = tag === 'h2' || tag === 'h3' || tag === 'label' ? 30 : tag === 'h4' || tag === 'button' ? 20 : 5;
    const tightness = Math.max(0, 220 - raw.length);
    const score = tagBonus + tightness;
    if (score > bestScore) {
      bestScore = score;
      bestEl = el;
    }
  }
  if (!bestEl) return false;

  const card = bestEl.closest<HTMLElement>('div.rounded-2xl, div.rounded-xl, section, form') || bestEl;
  card.scrollIntoView({ behavior: 'smooth', block: 'center' });
  const prevOutline = card.style.outline;
  const prevShadow = card.style.boxShadow;
  const prevTransition = card.style.transition;
  card.style.transition = 'box-shadow 0.25s ease, outline-color 0.25s ease';
  card.style.outline = '3px solid #f59e0b';
  card.style.boxShadow = '0 0 0 6px rgba(245, 158, 11, 0.22)';
  window.setTimeout(() => {
    card.style.outline = prevOutline;
    card.style.boxShadow = prevShadow;
    card.style.transition = prevTransition;
  }, 2600);
  return true;
}

export function AdminShell({
  active,
  onChange,
  onVisit,
  name,
  children,
  allowed,
  language = 'ar',
}: {
  active: string;
  onChange: (key: AdminSection) => void;
  onVisit: () => void;
  name?: string;
  children: React.ReactNode;
  allowed?: string[];
  language?: string;
}) {
  const ar = language === 'ar';
  const [search, setSearch] = useState('');
  const [pendingJump, setPendingJump] = useState<{ section: AdminSection; matchText: string; nonce: number } | null>(null);
  const contentRef = useRef<HTMLDivElement | null>(null);
  const [dark, setDark] = useState(() => { try { return localStorage.getItem(DARK_KEY) === '1'; } catch { return false; } });

  const toggleDark = () => {
    setDark(previous => {
      const next = !previous;
      try { localStorage.setItem(DARK_KEY, next ? '1' : '0'); } catch { /* storage unavailable */ }
      return next;
    });
  };

  const labelOf = (key: string, arTitle: string) => (ar ? arTitle : (adminSectionsEn[key]?.title || arTitle));
  const groupOf = (key: string, arGroup: string) => (ar ? arGroup : (adminSectionsEn[key]?.group || arGroup));

  const visible = adminSections.filter(s => !allowed || allowed.includes(s[0]));
  const visibleKeys = visible.map(s => s[0]);
  const hasQuery = search.trim().length > 0;
  const normQuery = normalizeAdminQuery(search);
  const sections = visible.filter(s =>
    !hasQuery
      || smartTextMatches(search, `${s[1]} ${s[3]} ${labelOf(s[0], s[1])} ${groupOf(s[0], s[3])}`)
      || (normQuery && normalizeAdminQuery(`${s[1]} ${s[3]} ${labelOf(s[0], s[1])} ${groupOf(s[0], s[3])}`).includes(normQuery))
  );
  const deepHits = hasQuery ? searchAdminDeepIndex(search, visibleKeys) : [];
  const activeEntry = adminSections.find(s => s[0] === active);

  // Scroll + highlight the exact matching control/card once the destination tab finishes rendering (including lazy chunks)
  useEffect(() => {
    if (!pendingJump || active !== pendingJump.section) return;
    let cancelled = false;
    let attempts = 0;
    const tryFocus = () => {
      if (cancelled) return;
      if (findAndHighlightAdminTarget(contentRef.current, pendingJump.matchText)) {
        setPendingJump(null);
        return;
      }
      attempts++;
      if (attempts < 14) {
        window.setTimeout(tryFocus, 160);
      } else {
        setPendingJump(null);
      }
    };
    const t = window.setTimeout(tryFocus, 80);
    return () => {
      cancelled = true;
      window.clearTimeout(t);
    };
  }, [active, pendingJump]);

  const jumpToDeepHit = (hit: AdminSearchEntry) => {
    onChange(hit.section);
    setPendingJump({ section: hit.section, matchText: hit.matchText || hit.labelAr, nonce: Date.now() });
  };

  const handleSearchKeyDown = (e: React.KeyboardEvent<HTMLInputElement>) => {
    if (e.key === 'Escape') {
      setSearch('');
      return;
    }
    if (e.key === 'Enter' && hasQuery) {
      if (deepHits.length > 0) {
        e.preventDefault();
        jumpToDeepHit(deepHits[0]);
      } else if (sections.length > 0) {
        e.preventDefault();
        onChange(sections[0][0]);
      }
    }
  };

  const renderDeepHits = () => {
    if (!hasQuery) return null;
    if (deepHits.length === 0 && sections.length === 0) {
      return (
        <div className="rounded-xl border border-dashed border-slate-200 bg-slate-50 px-3 py-4 text-center text-xs text-slate-500">
          {ar ? 'مفيش نتائج مطابقة — جرّب كلمة تانية' : 'No matching settings or tools'}
        </div>
      );
    }
    if (deepHits.length === 0) return null;
    return (
      <section className="mt-4 pt-3 border-t border-slate-200">
        <h2 className="text-[11px] font-bold text-amber-700 mb-2 px-2">
          {ar ? `نتائج داخل الصفحات (${deepHits.length})` : `Inside Pages (${deepHits.length})`}
        </h2>
        <div className="space-y-1">
          {deepHits.map(hit => {
            const parent = adminSections.find(s => s[0] === hit.section);
            const Icon = parent?.[2] || Settings;
            const parentLabel = parent ? labelOf(parent[0], parent[1]) : hit.section;
            return (
              <button
                key={hit.id}
                type="button"
                data-testid={`admin-deep-hit-${hit.id}`}
                onClick={() => jumpToDeepHit(hit)}
                className="flex w-full items-start gap-2.5 rounded-xl px-2.5 py-2 text-start text-xs hover:bg-amber-50 border border-transparent hover:border-amber-200 transition-colors"
              >
                <Icon className="w-3.5 h-3.5 mt-0.5 shrink-0 text-amber-600" />
                <span className="min-w-0 flex-1">
                  <span className="block font-bold text-slate-800 leading-snug">{ar ? hit.labelAr : hit.labelEn}</span>
                  <span className="block text-[10px] text-slate-500 mt-0.5">{parentLabel}</span>
                </span>
              </button>
            );
          })}
        </div>
      </section>
    );
  };

  // Admin-only "dark mode" for long shifts: a scoped filter-invert, not a storewide
  // theme — the customer storefront's own light-mode fix (StoreContext.tsx) is
  // untouched. Icons/photos are counter-inverted so they still read naturally.
  return <div className="min-h-screen bg-slate-50 text-slate-900">
    <header className="sticky top-0 z-30 bg-white border-b border-slate-200 px-4 sm:px-7 py-3.5 flex flex-wrap items-center justify-between gap-3">
      <div className="flex items-center gap-3"><JoeStoreLogo size="sm" showSubtitle={false} forceSurface="light" /><span className="text-xs sm:text-sm text-slate-500 border-s border-slate-200 ps-3">{ar ? 'مساحة إدارة المحل' : 'Store Admin Workspace'}</span></div>
      <div className="flex items-center gap-4 text-sm">
        <span className="hidden sm:inline text-slate-600">{ar ? `أهلًا، ${name}` : `Hi, ${name}`}</span>
        <button onClick={toggleDark} title={ar ? 'وضع العين المريحة للورديات الطويلة' : 'Eye-comfort mode for long shifts'} className="flex items-center gap-2 border border-slate-200 bg-white rounded-xl px-3 py-2 font-bold hover:bg-slate-50">
          {dark ? <Sun className="w-4 h-4 text-amber-600" /> : <Moon className="w-4 h-4" />}
        </button>
        <button onClick={onVisit} className="flex items-center gap-2 border border-slate-200 bg-white rounded-xl px-3 py-2 font-bold hover:bg-slate-50">{ar ? 'زيارة المتجر' : 'Visit Store'}<ArrowUpRight className="w-4 h-4" /></button>
      </div>
    </header>
    <div style={dark ? { filter: 'invert(0.93) hue-rotate(180deg)', background: '#fff' } : undefined}>
      {dark && <style>{'.admin-dark-scope img, .admin-dark-scope svg { filter: invert(1) hue-rotate(180deg); }'}</style>}
      <div className={dark ? 'admin-dark-scope' : ''}>
        <div className="max-w-[1700px] mx-auto lg:grid lg:grid-cols-[260px_minmax(0,1fr)] items-start">
          <aside className="lg:sticky lg:top-[82px] lg:max-h-[calc(100vh-82px)] lg:overflow-y-auto bg-white border-b lg:border-b-0 lg:border-e border-slate-200 p-4">
            <label className="lg:hidden text-sm font-bold block">{ar ? 'أقسام لوحة الإدارة' : 'Admin Sections'}<select className="mt-2 w-full border border-slate-300 p-3 rounded-xl bg-white" value={active} onChange={e => onChange(e.target.value as AdminSection)}>{visible.map(([key, title]) => <option value={key} key={key}>{labelOf(key, title)}</option>)}</select></label>

            <div className="relative mt-3 lg:mt-0 mb-3 lg:mb-5">
              <Search className="w-4 h-4 text-slate-400 pointer-events-none absolute top-1/2 -translate-y-1/2 start-3" />
              <input
                aria-label={ar ? 'بحث شامل في كل صفحات وأدوات الإدارة' : 'Search all admin pages and settings'}
                placeholder={ar ? 'ابحث عن أي إعداد أو أداة…' : 'Search any setting or tool…'}
                className="w-full rounded-xl border border-slate-200 ps-9 pe-8 py-2.5 text-sm bg-slate-50 focus:bg-white focus:border-amber-500 focus:outline-none"
                value={search}
                onChange={e => setSearch(e.target.value)}
                onKeyDown={handleSearchKeyDown}
              />
              {hasQuery && (
                <button
                  type="button"
                  aria-label={ar ? 'مسح البحث' : 'Clear search'}
                  onClick={() => setSearch('')}
                  className="absolute top-1/2 -translate-y-1/2 end-2.5 text-slate-400 hover:text-slate-700"
                >
                  <X className="w-4 h-4" />
                </button>
              )}
            </div>

            {hasQuery && <div className="lg:hidden mb-3">{renderDeepHits()}</div>}

            <nav aria-label={ar ? 'أقسام لوحة الإدارة' : 'Admin Sections'} className="hidden lg:block space-y-5">
              {[...new Set(sections.map(s => groupOf(s[0], s[3])))].map(group => (
                <section key={group}>
                  <h2 className="text-[11px] font-bold text-slate-500 mb-2 px-3">{group}</h2>
                  <div className="space-y-1">
                    {sections.filter(s => groupOf(s[0], s[3]) === group).map(([key, title, Icon]) => (
                      <button
                        key={key}
                        aria-current={active === key ? 'page' : undefined}
                        onClick={() => onChange(key)}
                        className={`flex w-full items-center gap-3 rounded-xl px-3 py-2.5 text-sm text-start ${active === key ? 'bg-amber-100 text-amber-900 font-bold' : 'text-slate-600 hover:bg-slate-50'}`}
                      >
                        <Icon className="w-4 h-4 shrink-0" />{labelOf(key, title)}
                      </button>
                    ))}
                  </div>
                </section>
              ))}
              {renderDeepHits()}
            </nav>
          </aside>
          <div ref={contentRef} className="min-w-0 p-4 sm:p-7">
            <div className="mb-6">
              <p className="text-xs text-slate-500 mb-1">{ar ? 'لوحة الإدارة' : 'Admin'} / {activeEntry ? groupOf(activeEntry[0], activeEntry[3]) : ''}</p>
              <h1 className="text-2xl font-black">{activeEntry ? labelOf(activeEntry[0], activeEntry[1]) : ''}</h1>
            </div>
            {children}
          </div>
        </div>
      </div>
    </div>
  </div>;
}
