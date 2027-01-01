import React, { useMemo, useState } from 'react';
import { useStore } from '../context/StoreContext';
import { useLanguage } from '../context/LanguageContext';
import { ProductCard } from '../components/ProductCard';
import { categoryLabels, parseReportNumber } from '../utils/inventoryReports';
import { getCategoryLabel } from '../utils/categories';
import { readStoredJson, writeStoredJson } from '../utils/browserStorage';
import { canPurchaseProduct } from '../utils/amazonEnricher';
import { sortCatalogProducts } from '../utils/productSorting';
import { matchesFinder, pageSlice } from '../utils/storeExpansion';
import { Pagination } from '../components/Pagination';
import { useAuth } from '../context/AuthContext';
import { neonDb } from '../services/neonDb';
const field = 'rounded-xl border border-slate-300 bg-white px-3 py-3 text-sm w-full text-slate-900';
type Preferences = { category: string; budget: string; brand: string };
const defaults: Preferences = { category: 'all', budget: '', brand: 'all' };
export function ShoppingPages({ mode }: { mode: 'brands' | 'finder' | 'help' | 'contact' | 'bundles' }) {
  const { products, settings, navigate, addToCart, cart, setIsCartOpen, isCatalogLoading, isCatalogReadyForReports, isCatalogError, isOfflineCatalog } = useStore();
  const { formatPrice, language, isRTL } = useLanguage();
  const ar = language === 'ar';
  const { user } = useAuth();
  const [query, setQuery] = useState(''), [notice, setNotice] = useState(''), [page, setPage] = useState(1);
  const [ticketPhone, setTicketPhone] = useState(user?.phone || ''), [ticketMessage, setTicketMessage] = useState('');
  const [ticketThread, setTicketThread] = useState<{ ticket: any; messages: any[] } | null>(null);
  const [ticketBusy, setTicketBusy] = useState(false), [ticketError, setTicketError] = useState(''), [ticketReply, setTicketReply] = useState('');
  const openTicket = async () => {
    if (!ticketPhone.trim() || !ticketMessage.trim()) {
      setTicketError(ar ? 'اكتب رقم هاتفك ونص رسالتك.' : 'Enter your phone number and message.');
      return;
    }
    setTicketBusy(true); setTicketError('');
    try {
      const result = await neonDb.createSupportTicket(ticketPhone.trim(), ticketMessage.trim(), user?.name, undefined);
      if (!result.success || !result.ticket) {
        setTicketError(result.error || (ar ? 'تعذر فتح المحادثة.' : 'Unable to start support chat.'));
        return;
      }
      const thread = await neonDb.getSupportTicket(result.ticket.id);
      setTicketThread(thread); setTicketMessage('');
    } finally { setTicketBusy(false); }
  };
  const sendTicketReply = async () => {
    if (!ticketThread || !ticketReply.trim()) return;
    setTicketBusy(true);
    try {
      await neonDb.replySupportTicket(ticketThread.ticket.id, 'customer', ticketReply.trim());
      setTicketThread(await neonDb.getSupportTicket(ticketThread.ticket.id));
      setTicketReply('');
    } finally { setTicketBusy(false); }
  };
  const [preferences, setPreferences] = useState<Preferences>(() => readStoredJson('joe_shopping_preferences', defaults, (v): v is Preferences => !!v && typeof v === 'object' && ['category','budget','brand'].every(k => typeof (v as any)[k] === 'string')));
  const [chosen, setChosen] = useState<string[]>([]);
  const active = useMemo(() => products.filter(p => p.is_active !== false), [products]);
  const contactEmail = String(settings.store_email || '').trim() || 'abdolailah586@gmail.com';
  const brands = [...new Set(active.map(p => p.brand).filter(b => b && b !== 'غير محدد' && b.toLowerCase() !== 'unspecified'))].sort();
  const update = (key: keyof Preferences, value: string) => { setPreferences(p => ({ ...p, [key]: value })); setPage(1); };
  const titles = ar
    ? { brands: 'تسوّق حسب الماركة', finder: 'اختار المنتج المناسب لك', bundles: 'جمّع باقتك', help: 'مركز المساعدة', contact: 'زورنا وتواصل معنا' }
    : { brands: 'Shop by Brand', finder: 'Find the Right Product', bundles: 'Build Your Bundle', help: 'Help Center', contact: 'Visit Us & Contact' };
  const hideAllPrices = settings?.hide_all_prices === true;
  const budget = parseReportNumber(preferences.budget) ?? Number.NaN;
  const validBudget = hideAllPrices || !preferences.budget.trim() || Number.isFinite(budget) && budget > 0;
  const suggested = sortCatalogProducts(
    active.filter(p => (hideAllPrices ? (p.in_stock !== false && p.stock > 0) : canPurchaseProduct(p)) && (preferences.category === 'all' || p.category === preferences.category) && (preferences.brand === 'all' || p.brand === preferences.brand) && (hideAllPrices || !preferences.budget.trim() || validBudget && p.price <= budget) && matchesFinder([p.name_ar,p.name_en,p.brand].join(' '),query)),
    'newest'
  );
  const slice = pageSlice(suggested, page, 24);
  const selected = active.filter(p => chosen.includes(p.id));
  const total = selected.reduce((n,p) => n+p.price,0);
  const addBundle = () => {
    if (hideAllPrices) return;
    if (!selected.length || selected.some(p => !canPurchaseProduct(p) || cart.filter(i => i.product.id === p.id).reduce((n,i) => n+i.quantity,0)+1 > p.stock)) {
      setNotice(ar ? 'راجع توافر المنتجات والكميات الموجودة بالفعل في سلتك.' : 'Check item availability and quantities already in your cart.');
      return;
    }
    selected.forEach(p => addToCart(p,1)); setChosen([]); setIsCartOpen(true);
  };
  const faqs = ar
    ? [
        ['إزاي أختار المنتج؟','استخدم الأقسام والماركات والفلاتر، أو مساعد الشراء لتحديد النوع والميزانية. التوافق الفني والموديل يُراجعان مع المحل عند الحاجة.'],
        ['إزاي أتتبع طلبي؟','افتح تتبع الطلب واكتب رقم الطلب ورقم الهاتف المسجل معه. تقدر تراجع الطلبات المرتبطة بحسابك من سجل المشتريات.'],
        ['إيه طرق الدفع المتاحة؟','الدفع عند الاستلام، InstaPay وVodafone Cash حسب خيارات إتمام الطلب. إيصال التحويل يراجعه المحل قبل تأكيد الدفع.'],
        ['رسوم الشحن كام؟',`رسوم الشحن تظهر في إتمام الطلب بعد اختيار المحافظة. الرسوم الافتراضية الحالية ${formatPrice(settings.shipping_fee_default)}.${settings.free_shipping_enabled !== false && settings.free_shipping_threshold > 0 ? ` الشحن المجاني من ${formatPrice(settings.free_shipping_threshold)} حسب إعدادات المتجر.` : ''}`],
        ['إزاي أعرف الضمان؟','راجع تفاصيل ضمان المنتج وتأكد من المحل من المدة ونطاق التغطية قبل الشراء. تفاصيل الأصناف التقديرية تحتاج تأكيدًا من المحل.'],
        ['الصورة مكتوب عليها توضيحية، يعني إيه؟','الصورة تمثل نوع المنتج وقد لا تطابق القطعة الفعلية بالكامل. تواصل مع المحل لطلب صورة وموديل القطعة المتاحة.'],
        ['السعر غير موجود، أعمل إيه؟','استخدم زر الاستفسار عن السعر. المنتج غير المسعر لا يمكن إضافته للشراء حتى يحدد المحل سعره.'],
        ['إزاي أراجع الاستبدال أو الإلغاء؟','تواصل مع المحل برقم الطلب وحالة المنتج لمعرفة الإجراء المناسب. يمكن متابعة حالة الطلب من حسابك.'],
      ]
    : [
        ['How do I choose the right product?','Use categories, brands, and filters, or the Buying Assistant to set your category and budget. Confirm technical compatibility with our store when needed.'],
        ['How do I track my order?','Open Track Order and enter your order number and registered phone number. Signed-in users can also view all orders in their profile history.'],
        ['What payment methods are accepted?','Cash on Delivery, InstaPay, Vodafone Cash, and online card payments depending on checkout availability.'],
        ['How much is shipping?',`Shipping fees calculate at checkout once you select your governorate. Default rate is ${formatPrice(settings.shipping_fee_default)}.${settings.free_shipping_enabled !== false && settings.free_shipping_threshold > 0 ? ` Free shipping starts at ${formatPrice(settings.free_shipping_threshold)}.` : ''}`],
        ['How can I check the warranty?','Review the recorded warranty details on each product page and confirm exact coverage terms with the store.'],
        ['What does Illustrative Image mean?','The photo represents the product type and may differ slightly from the exact unit in stock. Message us for live branch photos.'],
        ['A product has Ask for Price — what should I do?','Use the WhatsApp price inquiry button; items without a listed price cannot be ordered online until priced by the store.'],
        ['How do I request a return or cancellation?','Contact us via WhatsApp or your account with your order number and reason before dispatch or within the return window.'],
      ];
  return <div className="max-w-7xl mx-auto px-4 py-8 space-y-6"><div><button onClick={() => navigate('home')} className="text-xs text-slate-500 mb-3 hover:underline">{ar ? 'الرئيسية / JOE Store' : 'Home / JOE Store'}</button><h1 className="text-2xl sm:text-3xl font-black">{titles[mode]}</h1></div>
    {['brands', 'finder', 'bundles'].includes(mode) && (isCatalogError ?? (!isCatalogLoading && !isCatalogReadyForReports && !isOfflineCatalog)) && <p role="alert" className="rounded-xl border border-amber-200 bg-amber-50 p-4 text-sm text-amber-900">{ar ? 'تعذر تحديث الكتالوج الحالي. المعروض نسخة محلية مؤقتة؛ حدّث الصفحة بعد التأكد من الاتصال للحصول على أحدث المنتجات والأسعار.' : 'Unable to refresh live catalog. Showing cached snapshot; reload once connected for latest prices and stock.'}</p>}
    {mode === 'brands' && <><p className="text-slate-600 text-sm">{ar ? 'كل الماركات المسجلة في الكتالوج، وعدد المنتجات المعروضة لكل ماركة.' : 'All brands available in our catalog and their active product counts.'}</p><input aria-label={ar ? 'بحث عن ماركة' : 'Search brands'} className={`${field} max-w-xl`} placeholder={ar ? 'ابحث عن Anker أو Oraimo…' : 'Search Anker or Oraimo…'} value={query} onChange={e => setQuery(e.target.value)} /><div className="grid grid-cols-2 sm:grid-cols-3 lg:grid-cols-5 gap-4">{brands.filter(b => matchesFinder(b,query)).map(b => <button key={b} onClick={() => navigate('catalog',undefined,{category:'all',search:b})} className="bg-white border border-slate-200 rounded-2xl p-5 text-start hover:border-amber-400"><span className="w-10 h-10 rounded-xl bg-amber-50 text-amber-800 font-black flex items-center justify-center mb-3">{b.slice(0,2).toUpperCase()}</span><strong className="block">{b}</strong><span className="text-xs text-slate-500">{active.filter(p=>p.brand===b).length} {ar ? 'منتج' : 'items'}</span></button>)}</div></>}
    {(mode === 'finder' || mode === 'bundles') && <>
      <p className="text-sm text-slate-600">{mode === 'finder' ? (ar ? 'حدد نوع المنتج والميزانية؛ نعرض لك اختيارات متاحة من كتالوج المحل بدون افتراض مواصفات غير مسجلة.' : 'Pick your preferred category and budget to browse matching in-stock items from our catalog.') : (ar ? 'اختار من 2 إلى 4 منتجات واجمعها في سلة واحدة. الإجمالي هو مجموع الأسعار الحالية، والتوافق بين القطع يحتاج تأكيدك.' : 'Select 2 to 4 products to bundle into your cart at current catalog prices.')}</p>
      <div className="bg-white border border-slate-200 rounded-2xl p-5 grid sm:grid-cols-2 lg:grid-cols-4 gap-4"><label className="text-sm">{ar ? 'بتدور على إيه؟' : 'Looking for?'}<select className={`${field} mt-2`} value={preferences.category} onChange={e=>update('category',e.target.value)}><option value="all">{ar ? 'كل الأقسام' : 'All Categories'}</option>{Object.keys(categoryLabels).map(k=><option key={k} value={k}>{getCategoryLabel(k, ar) !== k ? getCategoryLabel(k, ar) : categoryLabels[k]}</option>)}</select></label>{!hideAllPrices && <label className="text-sm">{ar ? 'الميزانية القصوى للقطعة' : 'Max Budget per Item'}<input className={`${field} mt-2`} inputMode="decimal" value={preferences.budget} placeholder={ar ? 'بدون حد' : 'No limit'} onChange={e=>update('budget',e.target.value)} /></label>}<label className="text-sm">{ar ? 'الماركة' : 'Brand'}<select className={`${field} mt-2`} value={preferences.brand} onChange={e=>update('brand',e.target.value)}><option value="all">{ar ? 'كل الماركات' : 'All Brands'}</option>{brands.map(b=><option key={b}>{b}</option>)}</select></label><label className="text-sm">{ar ? 'بحث إضافي' : 'Keyword Filter'}<input className={`${field} mt-2`} value={query} onChange={e=>{setQuery(e.target.value);setPage(1)}} placeholder={ar ? 'اسم أو موديل' : 'Name or model'} /></label>
        {mode === 'finder' && <button className="rounded-xl px-4 py-3 bg-amber-500 text-black font-bold text-sm" onClick={()=>setNotice(writeStoredJson('joe_shopping_preferences',preferences) ? (ar ? 'تم حفظ اختياراتك في هذا المتصفح.' : 'Your preferences have been saved in this browser.') : (ar ? 'تعذر حفظ اختياراتك في المتصفح.' : 'Unable to save preferences in browser.'))} disabled={!validBudget}>{ar ? 'حفظ اختياراتي' : 'Save Preferences'}</button>}</div>
      {!validBudget && <p role="alert" className="text-rose-700">{ar ? 'اكتب ميزانية صحيحة أكبر من صفر، أو اتركها فارغة.' : 'Enter a valid budget greater than zero, or leave blank.'}</p>}
      {mode === 'bundles' && !hideAllPrices && <div className="sticky z-20 bg-white border border-amber-300 rounded-2xl p-4 flex flex-wrap justify-between items-center gap-3" style={{top:'calc(var(--store-header-height,160px) + 8px)'}}><div><strong>{selected.length} {ar ? 'منتجات' : 'items'} • {formatPrice(total)}</strong><p className="text-xs text-slate-500 mt-1">{selected.map(p=>ar ? (p.name_ar || p.name_en) : (p.name_en || p.name_ar)).join(' + ') || (ar ? 'علّم على المنتجات أسفل البطاقات' : 'Check products below cards to add to bundle')}</p></div><button disabled={selected.length < 2 || selected.length > 4} onClick={addBundle} className="bg-amber-500 text-black rounded-xl px-4 py-3 font-bold text-sm disabled:opacity-40">{ar ? 'إضافة الباقة للسلة' : 'Add Bundle to Cart'}</button></div>}
      {mode === 'bundles' && hideAllPrices && <div className="bg-emerald-50 border border-emerald-200 text-emerald-900 rounded-2xl p-4 flex flex-wrap justify-between items-center gap-3 text-sm font-bold"><span>{ar ? 'اسأل عن سعر الباقة عبر الواتساب' : 'Ask for bundle price via WhatsApp'}</span><a href={`https://wa.me/${settings.store_whatsapp.replace(/[^0-9]/g,'')}`} target="_blank" rel="noopener noreferrer" className="bg-emerald-600 hover:bg-emerald-700 text-white rounded-xl px-4 py-2 text-xs font-extrabold">{ar ? 'تواصل عبر الواتساب' : 'Chat on WhatsApp'}</a></div>}
      <p className="text-sm text-slate-500">{isCatalogLoading ? (ar ? 'جارٍ تحميل المنتجات…' : 'Loading products…') : `${suggested.length} ${ar ? 'اختيار متاح' : 'matching items'}`}</p>
      <div className="grid grid-cols-2 md:grid-cols-3 lg:grid-cols-4 gap-4">{validBudget && slice.rows.map(p=><div key={p.id} className="min-w-0"><ProductCard product={p} />{mode === 'bundles' && !hideAllPrices && <label className="flex gap-2 text-sm p-3 bg-white border border-slate-200 rounded-xl mt-2"><input type="checkbox" checked={chosen.includes(p.id)} disabled={!chosen.includes(p.id)&&chosen.length>=4} onChange={e=>setChosen(prev=>e.target.checked?[...prev,p.id]:prev.filter(id=>id!==p.id))} />{ar ? 'إضافة لاختيارات الباقة' : 'Add to bundle'}</label>}</div>)}</div>
      {!suggested.length && !isCatalogLoading && <p className="text-slate-600 bg-white border border-slate-200 p-8 rounded-2xl">{ar ? 'لا توجد اختيارات بهذه الشروط. جرّب ميزانية أعلى أو ماركة أخرى.' : 'No products match your criteria. Try a higher budget or another brand.'}</p>}
      <Pagination page={slice.page} pages={slice.pages} onChange={setPage} />
    </>}
    {mode === 'help' && <><div className="flex flex-wrap gap-3">{([['track-order','تتبع طلبي','Track My Order'],['profile','حسابي وطلباتي','My Account & Orders'],['contact','التواصل مع المحل','Contact Store']] as const).map(([key,aLabel,enLabel])=><button key={key} onClick={()=>navigate(key as any)} className="px-4 py-3 bg-white border border-slate-200 rounded-xl text-sm font-bold">{ar ? aLabel : enLabel}</button>)}</div><div className="max-w-3xl space-y-3">{faqs.map(([q,a])=><details key={q} className="bg-white border border-slate-200 rounded-2xl p-5"><summary className="cursor-pointer font-bold">{q}</summary><p className="mt-3 text-sm text-slate-600 leading-7">{a}</p></details>)}</div></>}
    {mode === 'contact' && <div className="grid md:grid-cols-2 gap-5"><section className="bg-white border border-slate-200 rounded-2xl p-6 space-y-4"><h2 className="font-bold text-lg">{ar ? settings.store_name_ar : (settings.store_name_en || settings.store_name_ar)}</h2><p className="text-slate-600">{ar ? settings.store_address_ar : (settings.store_address_en || settings.store_address_ar)}</p><p className="text-sm">{ar ? 'المواعيد:' : 'Hours:'} {ar ? settings.working_hours_ar : (settings.working_hours_en || settings.working_hours_ar)}</p><a className="block text-amber-800 font-bold" href={`tel:${settings.store_phone}`} dir="ltr">{settings.store_phone}</a><p className="text-sm"><span className="text-slate-600">{ar ? 'البريد الإلكتروني: ' : 'Email: '}</span><a className="text-amber-800 font-bold hover:underline break-all" dir="ltr" href={`mailto:${contactEmail}`}>{contactEmail}</a></p><a href={/^https?:\/\//i.test(String(settings.store_maps_url || '')) ? settings.store_maps_url : "https://maps.app.goo.gl/3zBufAuroNUgESUF8"} target="_blank" rel="noopener noreferrer" className="inline-block rounded-xl border border-slate-300 px-4 py-3 text-sm font-bold">{ar ? 'فتح العنوان على الخريطة' : 'Open Location on Map'}</a></section><section className="bg-white border border-slate-200 rounded-2xl p-6 space-y-4"><h2 className="font-bold text-lg">{ar ? 'استفسار عن منتج أو طلب' : 'Product or Order Inquiry'}</h2><p className="text-sm text-slate-600">{ar ? 'جهّز اسم الموديل أو كود الصنف أو رقم الطلب عشان نقدر نساعدك أسرع.' : 'Have the product model, SKU, or order number handy so we can assist you faster.'}</p><a className="inline-block rounded-xl bg-emerald-700 text-white text-on-brand px-4 py-3 font-bold text-sm" href={`https://wa.me/${settings.store_whatsapp.replace(/[^0-9]/g,'')}`} target="_blank" rel="noopener noreferrer">{ar ? 'فتح واتساب المحل' : 'Open Store WhatsApp'}</a><button onClick={()=>navigate('track-order')} className="block text-amber-800 font-bold text-sm">{ar ? 'تتبع طلب مسجل ←' : 'Track Existing Order →'}</button></section>
      <section className="md:col-span-2 bg-white border border-slate-200 rounded-2xl p-6 space-y-4">
        <h2 className="font-bold text-lg">{ar ? 'فتح محادثة مع المحل' : 'Start Support Chat'}</h2>
        {!ticketThread ? <div className="space-y-3 max-w-xl">
          <p className="text-sm text-slate-600">{ar ? 'بديل عن واتساب: افتح محادثة هنا وسيردّ عليك فريق المحل، وتقدر تكمل نفس المحادثة في أي وقت.' : 'Alternative to WhatsApp: start a chat here and our team will reply shortly.'}</p>
          <input className={field} value={ticketPhone} onChange={e => setTicketPhone(e.target.value)} placeholder={ar ? 'رقم هاتفك' : 'Your phone number'} />
          <textarea className={`${field} min-h-[90px]`} value={ticketMessage} onChange={e => setTicketMessage(e.target.value)} placeholder={ar ? 'اكتب استفسارك هنا…' : 'Write your message here…'} />
          {ticketError && <p role="alert" className="text-rose-700 text-sm">{ticketError}</p>}
          <button disabled={ticketBusy} onClick={openTicket} className="rounded-xl bg-amber-500 hover:bg-amber-400 text-black px-5 py-3 font-bold text-sm disabled:opacity-50">{ar ? 'إرسال وفتح المحادثة' : 'Send & Start Chat'}</button>
        </div> : <div className="max-w-xl space-y-3">
          <p className="text-sm text-emerald-700 bg-emerald-50 border border-emerald-200 rounded-xl p-3">{ar ? 'تم إرسال رسالتك. سيردّ عليك فريق المحل هنا قريبًا.' : 'Message sent. Our team will reply here soon.'}</p>
          <div className="space-y-2 max-h-72 overflow-auto border-y border-slate-100 py-2">
            {ticketThread.messages.map(entry => <div key={entry.id} className={`text-xs rounded-xl p-2.5 max-w-[85%] ${entry.sender_type === 'staff' ? (ar ? 'bg-amber-50 mr-auto' : 'bg-amber-50 ml-auto') : (ar ? 'bg-slate-100 ml-auto text-right' : 'bg-slate-100 mr-auto text-left')}`}>
              <p>{entry.body}</p><span className="text-[10px] text-slate-500 block mt-1">{new Date(entry.created_at).toLocaleString(ar ? 'ar-EG-u-nu-latn' : 'en-US')}</span>
            </div>)}
          </div>
          {ticketThread.ticket.status !== 'closed' ? <div className="flex gap-2">
            <input className={`${field} flex-1`} value={ticketReply} onChange={e => setTicketReply(e.target.value)} onKeyDown={e => e.key === 'Enter' && sendTicketReply()} placeholder={ar ? 'اكتب ردًا…' : 'Write a reply…'} />
            <button disabled={ticketBusy} onClick={sendTicketReply} className="rounded-xl bg-amber-500 hover:bg-amber-400 text-black px-5 font-bold text-sm">{ar ? 'إرسال' : 'Send'}</button>
          </div> : <p className="text-sm text-slate-500">{ar ? 'تم إغلاق هذه المحادثة من فريق المحل.' : 'This chat has been closed by store support.'}</p>}
        </div>}
      </section>
    </div>}
    {notice && <p role="status" className="rounded-xl p-4 bg-amber-50 text-amber-900 text-sm">{notice}</p>}
  </div>;
}
