import React, { useState, useEffect } from 'react';
import {
  User as UserIcon,
  MapPin,
  ShoppingBag,
  ShieldCheck,
  Phone,
  Mail,
  Plus,
  Trash2,
  CheckCircle,
  Clock,
  LogOut,
  ExternalLink,
  Edit,
  Save,
  BatteryMedium,
  Lock,
  KeyRound,
  AlertTriangle,
  Crown,
  LayoutDashboard,
  Sparkles,
  Camera,
  Check,
  X,
  FileText
} from 'lucide-react';
import { useAuth, UserAddress } from '../context/AuthContext';
import { DetailedAddressFields } from '../components/DetailedAddressFields';
import type { DeliveryAddressFields, Order } from '../types';
import { buildAddressDetails, formatDeliveryAddress, normalizeDigits, isGoogleMapsUrl, isSyntheticPhoneEmail } from '../utils/deliveryAddress';
import { useStore } from '../context/StoreContext';
import { useLanguage } from '../context/LanguageContext';
import { egyptianGovernorates } from '../data/governorates';
import { orderBelongsToAccount } from '../utils/storeExpansion';
import { InfoButton, useDetails } from '../components/DetailsDialog';
import { orderDetail, productDetail } from '../utils/detailModels';
import { getOptimizedImageUrl, getImageFallbackUrl } from '../utils/imageUrl';
import { InvoiceModal } from '../components/InvoiceModal';
import { neonDb } from '../services/neonDb';

const makeSvgAvatar = (bg1: string, bg2: string, accent: string, label: string) =>
  `data:image/svg+xml;utf8,${encodeURIComponent(
    `<svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 120 120"><defs><linearGradient id="g" x1="0" y1="0" x2="1" y2="1"><stop offset="0%" stop-color="${bg1}"/><stop offset="100%" stop-color="${bg2}"/></linearGradient></defs><rect width="120" height="120" rx="60" fill="url(#g)"/><circle cx="60" cy="45" r="20" fill="${accent}" opacity="0.92"/><path d="M26 106c5-20 19-30 34-30s29 10 34 30" fill="${accent}" opacity="0.92"/><text x="60" y="51" font-family="sans-serif" font-size="14" font-weight="bold" fill="${bg1}" text-anchor="middle">${label}</text></svg>`
  )}`;

const PRESET_AVATARS = [
  makeSvgAvatar('#0f172a', '#1e293b', '#f59e0b', 'JS'),
  makeSvgAvatar('#064e3b', '#047857', '#ecfdf5', 'PRO'),
  makeSvgAvatar('#312e81', '#4338ca', '#eef2ff', 'VIP'),
  makeSvgAvatar('#78350f', '#b45309', '#fef3c7', 'AU'),
  makeSvgAvatar('#881337', '#be123c', '#ffe4e6', 'EL'),
  makeSvgAvatar('#0f766e', '#0d9488', '#f0fdfa', 'JO')
];

export const Profile: React.FC = () => {
  const {
    user,
    isAdmin,
    canAccessAdmin,
    logout,
    logoutAll,
    updateProfile,
    changePassword,
    updateEmail,
    deleteAccount,
    addAddress,
    deleteAddress
  } = useAuth();

  const { orders, navigate, settings } = useStore();
  const { t, formatPrice, language, setLanguage } = useLanguage();
  const { openDetails } = useDetails();
  const inspectOrder = (order: import('../types').Order) => openDetails(orderDetail(order, formatPrice, p => openDetails(productDetail(p, language, formatPrice))));

  type ProfileTab = 'orders' | 'addresses' | 'warranties' | 'personal' | 'security' | 'danger' | 'preferences' | 'payments';
  const readTab = (): ProfileTab => { const key = typeof window === 'undefined' ? '' : new URLSearchParams(window.location.search).get('tab'); return ['orders','addresses','warranties','personal','security','danger','preferences','payments'].includes(key || '') ? key as ProfileTab : 'orders'; };
  const [activeTab, setTab] = useState<ProfileTab>(readTab);
  const setActiveTab = (key: ProfileTab) => { setTab(key); window.history.pushState({}, '', `/profile?tab=${key}`); };
  useEffect(() => { const restore = () => setTab(readTab()); window.addEventListener('popstate', restore); window.addEventListener('joe:navigate', restore); return () => { window.removeEventListener('popstate', restore); window.removeEventListener('joe:navigate', restore); }; }, []);


  // Notification Toast
  const [toast, setToast] = useState<{ type: 'success' | 'error'; msg: string } | null>(null);

  const showToast = (type: 'success' | 'error', msg: string) => {
    setToast({ type, msg });
    setTimeout(() => setToast(null), 5000);
  };

  // Address Form State
  const [showAddressForm, setShowAddressForm] = useState(false);
  const [newTitle, setNewTitle] = useState('المنزل');
  const [newGov, setNewGov] = useState(egyptianGovernorates[0].name_ar);
  const [newCity, setNewCity] = useState('');
  const [newDetails, setNewDetails] = useState('');
  const [newDelivery, setNewDelivery] = useState<DeliveryAddressFields>({ address_type: 'home' });
  const [isSavingAddress, setIsSavingAddress] = useState(false);

  // Personal Info Form State
  const [nameInput, setNameInput] = useState(user?.name || '');
  const [phoneInput, setPhoneInput] = useState(user?.phone || '');
  const [bioInput, setBioInput] = useState(user?.bio || '');
  const [avatarInput, setAvatarInput] = useState(user?.avatar || PRESET_AVATARS[0]);
  const [showAvatarPicker, setShowAvatarPicker] = useState(false);
  const [isSavingPersonal, setIsSavingPersonal] = useState(false);

  // Security Form State (Change Password)
  const [oldPassword, setOldPassword] = useState('');
  const [newPassword, setNewPassword] = useState('');
  const [confirmPassword, setConfirmPassword] = useState('');
  const [isChangingPass, setIsChangingPass] = useState(false);

  // Email Change State
  const [emailInput, setEmailInput] = useState(user?.email || '');
  const [isChangingEmail, setIsChangingEmail] = useState(false);

  // Delete Account Confirmation State
  const [deleteConfirmText, setDeleteConfirmText] = useState('');
  const [showDeleteModal, setShowDeleteModal] = useState(false);
  const [isDeleting, setIsDeleting] = useState(false);
  const [invoiceOrder, setInvoiceOrder] = useState<Order | null>(null);

  if (!user) {
    return (
      <div className="max-w-md mx-auto my-16 p-8 rounded-3xl bg-white border border-slate-200 text-center space-y-4 font-cairo shadow-2xl">
        <div className="w-16 h-16 rounded-full bg-amber-500/10 border border-amber-500/20 flex items-center justify-center mx-auto text-amber-700">
          <UserIcon className="w-8 h-8" />
        </div>
        <h2 className="text-xl font-bold text-slate-900">تسجيل الدخول مطلوب</h2>
        <p className="text-xs text-slate-600">يرجى تسجيل الدخول أو إنشاء حساب لعرض ملفك وطلباتك.</p>
        <button
          onClick={() => navigate('home')}
          className="px-6 py-2.5 rounded-xl bg-amber-500 hover:bg-amber-400 text-black font-bold text-xs shadow-glow-gold transition-all"
        >
          العودة للرئيسية
        </button>
      </div>
    );
  }

  // Filter orders made by this user
  const userOrders = orders.filter(o => orderBelongsToAccount(o, user));

  // 1. Handle Save Personal Profile
  const handleSavePersonalInfo = async (e: React.FormEvent) => {
    e.preventDefault();
    setIsSavingPersonal(true);
    try {
      const res = await updateProfile({
        name: nameInput.trim(),
        phone: phoneInput.trim(),
        avatar: avatarInput,
        bio: bioInput.trim()
      });
      if (res.success) {
        showToast('success', 'تم حفظ وتحديث بيانات حسابك بنجاح في قاعدة البيانات.');
      } else {
        showToast('error', res.error || 'تعذر تحديث البيانات.');
      }
    } catch (err: any) {
      showToast('error', err.message || 'حدث خطأ أثناء الحفظ.');
    } finally {
      setIsSavingPersonal(false);
    }
  };

  // 2. Handle Change Password
  const handleChangePassword = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!newPassword || newPassword.length < 8 || !/[A-Za-z\u0600-\u06FF]/.test(newPassword) || !/\d/.test(newPassword)) {
      showToast('error', 'يجب أن تتكون كلمة المرور الجديدة من 8 أحرف على الأقل وتحتوي على حروف وأرقام.');
      return;
    }
    if (newPassword !== confirmPassword) {
      showToast('error', 'كلمة المرور الجديدة غير متطابقة مع تأكيد كلمة المرور.');
      return;
    }

    setIsChangingPass(true);
    try {
      const res = await changePassword(oldPassword, newPassword);
      if (res.success) {
        showToast('success', 'تم تحديث كلمة المرور الخاصة بك بنجاح!');
        setOldPassword('');
        setNewPassword('');
        setConfirmPassword('');
      } else {
        showToast('error', res.error || 'فشل تحديث كلمة المرور.');
      }
    } catch (err: any) {
      showToast('error', err.message || 'حدث خطأ أثناء تغيير كلمة المرور.');
    } finally {
      setIsChangingPass(false);
    }
  };

  // 3. Handle Change Email
  const handleChangeEmail = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!emailInput || !emailInput.includes('@')) {
      showToast('error', 'يرجى إدخال بريد إلكتروني صحيح.');
      return;
    }
    if (emailInput.trim().toLowerCase() === user.email.toLowerCase()) {
      showToast('error', 'هذا هو بريدك الإلكتروني الحالي بالفعل.');
      return;
    }

    setIsChangingEmail(true);
    try {
      const res = await updateEmail(emailInput);
      if (res.success) {
        showToast('success', 'تم تعديل البريد الإلكتروني لحسابك بنجاح!');
      } else {
        showToast('error', res.error || 'فشل تحديث البريد الإلكتروني.');
      }
    } catch (err: any) {
      showToast('error', err.message || 'حدث خطأ.');
    } finally {
      setIsChangingEmail(false);
    }
  };

  // 4. Handle Delete Account
  const handleDeleteAccount = async () => {
    if (deleteConfirmText !== 'حذف' && deleteConfirmText !== 'DELETE') {
      showToast('error', 'يرجى كتابة كلمة "حذف" في المربع لتأكيد الحذف.');
      return;
    }

    if (user.email?.toLowerCase() === 'abdolailah586@gmail.com') {
      showToast('error', 'لا يمكن حذف الحساب الرئيسي للمالك (abdolailah586@gmail.com).');
      setShowDeleteModal(false);
      return;
    }

    setIsDeleting(true);
    try {
      const res = await deleteAccount();
      if (res.success) {
        navigate('home');
      } else {
        showToast('error', res.error || 'تعذر حذف الحساب.');
        setIsDeleting(false);
      }
    } catch (err: any) {
      showToast('error', err.message || 'حدث خطأ أثناء محاولة حذف الحساب.');
      setIsDeleting(false);
    }
  };

  // 5. Handle Add Address
  const handleAddAddress = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!newCity.trim() || !newDelivery.district?.trim() || !newDelivery.street?.trim()) return;
    if (!isGoogleMapsUrl(newDelivery.google_maps_url || '')) { showToast('error', 'يرجى إدخال رابط صحيح من Google Maps.'); return; }
    setIsSavingAddress(true);
    try {
      const result = await addAddress({ ...newDelivery, extra_details: newDetails,
        postal_code: newDelivery.postal_code ? normalizeDigits(newDelivery.postal_code) : undefined,
        title: newTitle.trim() || 'المنزل', governorate: newGov, city: newCity.trim(),
        details: buildAddressDetails(newDelivery, newDetails), isDefault: user.addresses.length === 0
      });
      if (!result.success) { showToast('error', result.error || 'تعذّر حفظ العنوان.'); return; }
      setShowAddressForm(false); setNewDetails(''); setNewCity(''); setNewDelivery({ address_type: 'home' });
      showToast('success', 'تم حفظ عنوانك بكل تفاصيله.');
    } finally { setIsSavingAddress(false); }
  };

  return (
    <div className="max-w-5xl mx-auto px-4 py-8 space-y-8 font-cairo">
      {/* Toast Alert */}
      {toast && (
        <div className={`p-4 rounded-2xl flex items-center justify-between text-xs font-bold transition-all shadow-xl animate-fade-in ${
          toast.type === 'success'
            ? 'bg-emerald-500/15 border border-emerald-500/30 text-emerald-700'
            : 'bg-rose-500/15 border border-rose-500/30 text-rose-700'
        }`}>
          <div className="flex items-center gap-2">
            {toast.type === 'success' ? <CheckCircle className="w-4 h-4" /> : <AlertTriangle className="w-4 h-4" />}
            <span>{toast.msg}</span>
          </div>
          <button onClick={() => setToast(null)} className="text-slate-900 hover:text-slate-900">✕</button>
        </div>
      )}

      {/* Admin Special Notification Banner */}
      {canAccessAdmin && (
        <div className="p-4 rounded-2xl bg-gradient-to-r from-amber-500/20 via-amber-500/10 to-transparent border border-amber-500/40 flex flex-col sm:flex-row items-center justify-between gap-3 shadow-glow-gold">
          <div className="flex items-center gap-3">
            <div className="w-10 h-10 rounded-xl bg-amber-500/20 border border-amber-500/40 flex items-center justify-center text-amber-700">
              <Crown className="w-5 h-5" />
            </div>
            <div>
              <h3 className="font-black text-amber-700 text-xs sm:text-sm">{isAdmin ? 'حساب مدير كامل' : 'لديك أقسام مسموحة في لوحة الإدارة'}</h3>
              <p className="text-[11px] text-slate-600">{isAdmin ? 'يمكنك إدارة المتجر وتحديد صلاحيات المستخدمين.' : 'افتح لوحة الإدارة للوصول للأقسام التي حددها لك المدير.'}</p>
            </div>
          </div>
          <button
            onClick={() => navigate('admin')}
            className="px-4 py-2 rounded-xl bg-amber-500 hover:bg-amber-400 text-black font-extrabold text-xs flex items-center gap-1.5 shadow-md transition-all flex-shrink-0"
          >
            <LayoutDashboard className="w-4 h-4" />
            <span>فتح لوحة التحكم الإدارية ←</span>
          </button>
        </div>
      )}

      {/* 1. Header Profile Banner */}
      <div className="p-6 sm:p-8 rounded-3xl bg-white border border-amber-500/30 shadow-2xl flex flex-col sm:flex-row items-center justify-between gap-6 relative overflow-hidden">
        <div className="flex flex-col sm:flex-row items-center gap-5 text-center sm:text-right">
          <div className="relative group">
            <img
              src={user.avatar || PRESET_AVATARS[0]}
              alt=""
              className="w-20 h-20 rounded-full object-cover border-2 border-amber-400 shadow-glow-gold"
            />
            <button
              onClick={() => { setActiveTab('personal'); setShowAvatarPicker(true); }}
              className="absolute inset-0 bg-white/90 rounded-full flex items-center justify-center opacity-0 group-hover:opacity-100 transition-opacity text-amber-700"
              title="تغيير الصورة الرمزية"
            >
              <Camera className="w-5 h-5" />
            </button>
          </div>

          <div>
            <div className="flex flex-wrap items-center justify-center sm:justify-start gap-2">
              <h1 className="text-xl sm:text-2xl font-black text-slate-900">{user.name}</h1>
              {isAdmin ? (
                <span className="px-2.5 py-0.5 rounded-full bg-amber-500/20 text-amber-700 text-[10px] font-black border border-amber-500/40 flex items-center gap-1 shadow-glow-gold">
                  <Crown className="w-3 h-3 text-amber-700" />
                  <span>مسؤول المتجر (Admin)</span>
                </span>
              ) : (
                <span className="px-2.5 py-0.5 rounded-full bg-blue-500/20 text-blue-700 text-[10px] font-bold border border-blue-500/30">
                  عميل مميز (VIP Customer)
                </span>
              )}

              <span className="px-2 py-0.5 rounded-md bg-slate-100 text-slate-600 text-[10px] font-outfit">
                {user.provider === 'google'
                  ? 'Google Auth'
                  : (user.provider === 'phone' || isSyntheticPhoneEmail(user.email))
                    ? 'حساب سريع برقم الهاتف'
                    : 'Verified Email'}
              </span>
            </div>

            <p className="text-xs text-slate-600 mt-2 flex flex-wrap items-center justify-center sm:justify-start gap-3 font-outfit">
              {!isSyntheticPhoneEmail(user.email) && (
                <>
                  <span className="flex items-center gap-1">
                    <Mail className="w-3.5 h-3.5 text-amber-700" />
                    <span>{user.email}</span>
                  </span>
                  <span>•</span>
                </>
              )}
              <span className="flex items-center gap-1">
                <Phone className="w-3.5 h-3.5 text-emerald-700" />
                <span>{user.phone || 'لم يسجل هاتف'}</span>
              </span>
            </p>

            {user.bio && (
              <p className="text-xs text-slate-600 mt-1.5 line-clamp-1 italic">
                "{user.bio}"
              </p>
            )}
          </div>
        </div>

        {/* Action Controls */}
        <div className="flex items-center gap-2">
          <button
            onClick={logout}
            className="px-4 py-2 rounded-xl bg-slate-100 hover:bg-rose-500/20 text-slate-600 hover:text-rose-700 border border-slate-200 text-xs font-bold flex items-center gap-1.5 transition-all"
          >
            <LogOut className="w-4 h-4" />
            <span>تسجيل الخروج</span>
          </button>
        </div>
      </div>

      <div className="grid lg:grid-cols-[230px_minmax(0,1fr)] gap-6 items-start">
        <aside className="bg-white rounded-2xl border border-slate-200 p-3 lg:sticky" style={{ top: 'calc(var(--store-header-height, 160px) + 16px)' }}>
          <h2 className="font-bold px-3 py-2 text-sm">حسابي</h2>
          <nav aria-label="إعدادات الحساب" className="grid grid-cols-2 sm:grid-cols-3 lg:grid-cols-1 gap-1">{([
            ['personal','الملف الشخصي',UserIcon], ['addresses','العناوين',MapPin], ['preferences','اللغة والتفضيلات',Sparkles], ['security','الأمان',Lock], ['danger','إدارة الحساب',AlertTriangle], ['orders','سجل المشتريات',ShoppingBag], ['payments','مدفوعاتي',FileText], ['warranties','الضمانات',ShieldCheck]
          ] as const).map(([key,title,Icon]) => <button key={key} onClick={() => setActiveTab(key)} aria-current={activeTab === key ? 'page' : undefined} className={`flex items-center gap-3 p-3 rounded-xl text-sm text-start ${activeTab === key ? 'bg-amber-50 text-amber-900 font-bold' : 'text-slate-600 hover:bg-slate-50'}`}><Icon className="w-4 h-4 shrink-0" />{title}</button>)}</nav>
          {settings.points_settings?.enabled !== false && (
            <button onClick={() => navigate('points')} className="block px-3 py-3 text-sm font-bold text-amber-700">نقاطي ومكافآتي</button>
          )}
          <button onClick={() => navigate('wishlist',undefined,{category:'all',search:''})} className="block px-3 py-3 text-sm text-slate-700">المفضلة</button><button onClick={() => navigate('recent',undefined,{category:'all',search:''})} className="block px-3 py-3 text-sm text-slate-700">شاهدتها مؤخرًا</button><button onClick={() => navigate('finder')} className="block px-3 py-3 text-sm text-slate-700">اختياراتي ومساعد الشراء</button>
        </aside>
        <div className="min-w-0 space-y-5">
          {activeTab === 'preferences' && <section className="p-6 rounded-2xl bg-white border border-slate-200 space-y-5"><h2 className="text-lg font-bold">اللغة وتفضيلات التسوق</h2><label className="block text-sm">لغة العرض<select className="block mt-2 w-full border border-slate-300 rounded-xl p-3 bg-white" value={language} onChange={e => setLanguage(e.target.value as any)}><option value="ar">العربية</option><option value="en">English</option></select></label><p className="text-sm text-slate-600">اللغة والمفضلة وسجل المشاهدة محفوظة في هذا المتصفح. تقدر تضبط ميزانيتك واهتماماتك في مساعد الشراء.</p><button onClick={() => navigate('finder')} className="px-4 py-3 rounded-xl bg-amber-500 text-black font-bold">ضبط اختياراتي</button></section>}
          {activeTab === 'payments' && <section className="space-y-3"><div className="p-5 rounded-2xl bg-white border border-slate-200"><h2 className="text-lg font-bold">سجل المدفوعات</h2><p className="mt-2 text-sm text-slate-600">حالة الدفع المسجلة لكل طلب؛ التحويل يحتاج مراجعة المحل قبل اعتباره مؤكدًا.</p></div>{userOrders.length ? userOrders.map(o => <div key={o.id} className="p-4 bg-white border border-slate-200 rounded-2xl flex flex-wrap gap-4 justify-between text-sm"><button type="button" className="detail-info-button font-bold" onClick={() => inspectOrder(o)}>#{o.order_number}</button><span>{o.payment_method === 'cod' ? 'عند الاستلام' : o.payment_method === 'instapay' ? 'InstaPay' : o.payment_method === 'vodafone_cash' ? 'فودافون كاش' : 'طريقة أخرى'}</span><span>{o.payment_status === 'verified' ? 'مؤكد من المحل' : o.payment_status === 'paid' ? 'مسجل كمدفوع' : 'غير مدفوع'}</span><strong>{formatPrice(o.total)}</strong></div>) : <p className="p-6 bg-white rounded-2xl border border-slate-200 text-slate-600">لا توجد مدفوعات مرتبطة بطلباتك حتى الآن.</p>}</section>}

      {/* TAB 1: ORDERS */}
      {activeTab === 'orders' && (
        <div className="space-y-4">
          {userOrders.length === 0 ? (
            <div className="p-12 text-center rounded-3xl bg-white border border-slate-200 space-y-3">
              <ShoppingBag className="w-12 h-12 text-slate-500 mx-auto" />
              <h3 className="font-bold text-slate-900 text-base">لا توجد طلبات سابقة حتى الآن</h3>
              <p className="text-xs text-slate-600">استكشف أحدث الهواتف والإكسسوارات وسجل طلبك الأول!</p>
              <button
                onClick={() => navigate('catalog')}
                className="px-6 py-2.5 rounded-xl bg-amber-500 hover:bg-amber-400 text-black font-bold text-xs shadow-glow-gold"
              >
                تصفح المنتجات الآن
              </button>
            </div>
          ) : (
            userOrders.map((ord) => (
              <div key={ord.id} className="p-6 rounded-3xl bg-white border border-slate-200 space-y-4 shadow-xl">
                <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-3 pb-3 border-b border-slate-200">
                  <div className="flex items-center gap-3">
                    <button type="button" onClick={() => inspectOrder(ord)} className="detail-info-button font-bold text-slate-900 font-outfit text-base">#{ord.order_number}</button>
                    <span className="px-2.5 py-0.5 rounded-full text-xs font-bold bg-amber-500/20 text-amber-700 border border-amber-500/30">
                      {ord.order_status === 'pending' && 'قيد المراجعة'}
                      {ord.order_status === 'confirmed' && 'تم التأكيد'}
                      {ord.order_status === 'shipped' && 'تم الشحن'}
                      {ord.order_status === 'delivered' && 'تم التوصيل بنجاح'}
                    </span>
                    <span className="text-xs text-slate-600 font-outfit">
                      {new Date(ord.created_at).toLocaleDateString('ar-EG-u-nu-latn')}
                    </span>
                  </div>

                  <button type="button" onClick={() => inspectOrder(ord)} className="detail-info-button text-lg font-black text-amber-700 font-outfit">{formatPrice(ord.total)}</button>
                </div>

                {/* Items */}
                <div className="space-y-2">
                  {ord.items.map((it, i) => (
                    <div key={i} className="flex items-center justify-between text-xs text-slate-600">
                      <div className="flex items-center gap-2">
                        <img
                          src={getOptimizedImageUrl(it.product.images[0], 'thumb')}
                          onError={e => {
                            const next = getImageFallbackUrl(e.currentTarget.src, it.product.images[0]);
                            if (next === '/product-placeholder.svg') e.currentTarget.onerror = null;
                            e.currentTarget.src = next;
                          }}
                          alt=""
                          loading="lazy"
                          decoding="async"
                          className="w-10 h-10 rounded-lg object-cover bg-slate-100"
                        />
                        <div>
                          <button type="button" className="detail-info-button text-start font-bold text-slate-900 block" onClick={() => openDetails(productDetail(it.product, language, formatPrice))}>{it.product.name_ar}</button>
                          <span className="text-[10px] text-slate-600">{it.selected_storage || it.product.storage} • {it.selected_color || it.product.color_ar}</span>
                        </div>
                      </div>
                      <span className="font-outfit font-bold">{formatPrice(it.product.price * it.quantity)}</span>
                    </div>
                  ))}
                </div>

                <div className="pt-3 border-t border-slate-200 flex flex-wrap items-center justify-between gap-2 text-xs">
                  <span className="text-slate-600">التوصيل إلى: {[ord.governorate, ord.city].filter(Boolean).join(' - ')}</span>
                  <div className="flex items-center gap-3">
                    <button
                      type="button"
                      onClick={() => setInvoiceOrder(ord)}
                      className="px-3 py-1.5 rounded-lg bg-slate-900 hover:bg-slate-800 text-amber-400 font-bold inline-flex items-center gap-1"
                    >
                      <FileText className="w-3.5 h-3.5" />
                      <span>الفاتورة الإلكترونية (QR)</span>
                    </button>
                    <button
                      onClick={() => navigate('track-order')}
                      className="text-amber-700 hover:underline flex items-center gap-1 font-bold"
                    >
                      <span>تتبع مسار الشحنة</span>
                      <ExternalLink className="w-3.5 h-3.5" />
                    </button>
                  </div>
                </div>
              </div>
            ))
          )}
        </div>
      )}

      {/* TAB 2: SAVED ADDRESSES */}
      {activeTab === 'addresses' && (
        <div className="space-y-4">
          <div className="flex items-center justify-between">
            <div>
              <h3 className="font-bold text-sm text-slate-900">دفتر عناوين الشحن</h3>
              <p className="text-[11px] text-slate-600">احفظ عناوينك المفضلة (المنزل، العمل) لتسريع الشحن بضغطة زر واحدة.</p>
            </div>
            <button
              onClick={() => setShowAddressForm(!showAddressForm)}
              className="px-4 py-2 rounded-xl bg-amber-500 hover:bg-amber-400 text-black font-bold text-xs flex items-center gap-1.5 shadow-glow-gold"
            >
              <Plus className="w-4 h-4" />
              <span>إضافة عنوان جديد</span>
            </button>
          </div>

          {showAddressForm && (
            <form onSubmit={handleAddAddress} className="p-6 rounded-3xl bg-white border border-amber-500/40 space-y-4 text-xs">
              <h4 className="font-bold text-slate-900 text-sm">بيانات العنوان الجديد</h4>
              <div className="grid grid-cols-1 sm:grid-cols-3 gap-3">
                <div>
                  <label className="block text-slate-600 mb-1">تسمية العنوان:</label>
                  <input
                    type="text"
                    value={newTitle}
                    onChange={(e) => setNewTitle(e.target.value)}
                    placeholder="المنزل، العمل، إلخ"
                    className="w-full bg-slate-100 border border-slate-200 rounded-xl p-2.5 text-slate-900"
                  />
                </div>
                <div>
                  <label className="block text-slate-600 mb-1">المحافظة:</label>
                  <select
                    value={newGov}
                    onChange={(e) => { setNewGov(e.target.value); setNewCity(''); }}
                    className="w-full bg-slate-100 border border-slate-200 rounded-xl p-2.5 text-slate-900"
                  >
                    {egyptianGovernorates.map(g => (
                      <option key={g.id} value={g.name_ar}>{g.name_ar}</option>
                    ))}
                  </select>
                </div>
                <div>
                  <label className="block text-slate-600 mb-1">المدينة / الحي:</label>
                  <input
                    type="text"
                    required aria-label="المدينة / المركز" value={newCity}
                    onChange={(e) => setNewCity(e.target.value)}
                    placeholder="المنصورة، طلخا، ميت غمر..."
                    className="w-full bg-slate-100 border border-slate-200 rounded-xl p-2.5 text-slate-900"
                  />
                </div>
              </div>

              <DetailedAddressFields value={newDelivery} onChange={setNewDelivery} showMap />
              <div>
                <label className="block text-slate-600 mb-1">تفاصيل إضافية (اختياري):</label>
                <input
                  type="text"
                  maxLength={500}
                  value={newDetails}
                  onChange={(e) => setNewDetails(e.target.value)}
                  placeholder="الشارع، رقم العمارة، الشقة، علامة مميزة"
                  className="w-full bg-slate-100 border border-slate-200 rounded-xl p-2.5 text-slate-900"
                />
              </div>

              <div className="flex justify-end gap-2 pt-2">
                <button
                  type="button"
                  onClick={() => setShowAddressForm(false)}
                  className="px-4 py-2 rounded-xl bg-slate-100 text-slate-600"
                >
                  إلغاء
                </button>
                <button
                  type="submit"
                  disabled={isSavingAddress}
                  className="px-5 py-2 rounded-xl bg-amber-500 text-black font-bold"
                >
                  {isSavingAddress ? 'جاري حفظ العنوان…' : 'حفظ العنوان'}
                </button>
              </div>
            </form>
          )}

          <div className="grid grid-cols-1 sm:grid-cols-2 gap-4">
            {user.addresses.map((addr) => (
              <div key={addr.id} className="p-5 rounded-2xl bg-white border border-slate-200 space-y-2 relative shadow-lg">
                <div className="flex items-center justify-between">
                  <div className="flex items-center gap-2">
                    <MapPin className="w-4 h-4 text-amber-700" />
                    <strong className="text-slate-900 text-xs">{addr.title}</strong>
                    {addr.isDefault && (
                      <span className="px-2 py-0.2 rounded bg-emerald-500/20 text-emerald-700 text-[10px] font-bold">
                        افتراضي
                      </span>
                    )}
                  </div>
                  <button
                    onClick={async () => { const result = await deleteAddress(addr.id); showToast(result.success ? 'success' : 'error', result.success ? 'تم حذف العنوان بنجاح.' : result.error || 'تعذّر حذف العنوان.'); }}
                    className="text-slate-500 hover:text-rose-700 p-1 transition-colors"
                    title="حذف العنوان"
                  >
                    <Trash2 className="w-3.5 h-3.5" />
                  </button>
                </div>
                <p className="text-xs text-slate-900 font-bold">{[addr.governorate, addr.city].filter(Boolean).join(' - ')}</p>
                <p className="text-xs text-slate-600">{formatDeliveryAddress({ ...addr, governorate: undefined, city: undefined })}</p>
              </div>
            ))}
          </div>
        </div>
      )}

      {activeTab === 'warranties' && <section className="space-y-4"><h2 className="text-lg font-bold">ضمان المنتجات في طلباتك المسلّمة</h2><p className="text-sm text-slate-600">نعرض المدة المسجلة للمنتج فقط. تاريخ بدء الضمان وتغطيته يُراجعان مع فاتورتك والمحل.</p>{userOrders.filter(o => o.order_status === 'delivered').flatMap(o => o.items.filter(i => i.product.warranty_months > 0).map((item, index) => <InfoButton key={`${o.id}-${index}`} className="w-full text-start rounded-xl bg-white border border-slate-200 p-4" details={{ ...productDetail(item.product, language, formatPrice), facts: [...(productDetail(item.product, language, formatPrice).facts || []), { label: 'الطلب', value: `#${o.order_number}` }] }}><strong className="block">{item.product.name_ar}</strong><span className="block mt-2 text-sm">ضمان مسجل: {item.product.warranty_months} شهر · طلب #{o.order_number}</span></InfoButton>))}{!userOrders.some(o => o.order_status === 'delivered' && o.items.some(i => i.product.warranty_months > 0)) && <p className="p-5 rounded-xl bg-white border border-slate-200 text-sm text-slate-600">لا توجد منتجات بضمان مسجل ضمن طلباتك المسلّمة حاليًا.</p>}</section>}

      {/* TAB 4: PERSONAL INFO & AVATAR PICKER */}
      {activeTab === 'personal' && (
        <div className="p-6 sm:p-8 rounded-3xl bg-white border border-slate-200 shadow-2xl space-y-6">
          <div className="border-b border-slate-200 pb-4">
            <h3 className="font-bold text-slate-900 text-base">تعديل الملف الشخصي والبيانات الإضافية</h3>
            <p className="text-xs text-slate-600 mt-1">خصص اسمك، صورة حسابك، رقم هاتفك للتواصل السريع ومعلومات التوصيل.</p>
          </div>

          <form onSubmit={handleSavePersonalInfo} className="space-y-6 text-xs font-cairo max-w-2xl">
            {/* Avatar Selection */}
            <div>
              <label className="block text-slate-600 mb-2 font-bold">الصورة الرمزية للحساب (Avatar):</label>
              <div className="flex items-center gap-3 overflow-x-auto pb-2">
                {PRESET_AVATARS.map((av, idx) => (
                  <button
                    type="button"
                    key={idx}
                    onClick={() => setAvatarInput(av)}
                    className={`relative w-14 h-14 rounded-2xl overflow-hidden border-2 transition-all flex-shrink-0 ${
                      avatarInput === av ? 'border-amber-400 scale-105 shadow-glow-gold' : 'border-slate-200 opacity-70 hover:opacity-100'
                    }`}
                  >
                    <img src={av} alt="" className="w-full h-full object-cover" />
                    {avatarInput === av && (
                      <div className="absolute inset-0 bg-amber-500/30 flex items-center justify-center">
                        <Check className="w-5 h-5 text-amber-700 font-black" />
                      </div>
                    )}
                  </button>
                ))}
              </div>

              {/* Custom Image URL input */}
              <div className="mt-3">
                <input
                  type="url"
                  value={avatarInput}
                  onChange={(e) => setAvatarInput(e.target.value)}
                  placeholder="أو ضع رابط صورة خارجي مخصص (URL)..."
                  className="w-full bg-slate-100 border border-slate-200 rounded-xl p-2.5 text-slate-900 font-mono text-xs focus:outline-none focus:border-amber-400"
                />
              </div>
            </div>

            <div className="grid grid-cols-1 sm:grid-cols-2 gap-4">
              <div>
                <label className="block text-slate-600 mb-1.5 font-bold">الاسم الكامل *</label>
                <input
                  type="text"
                  required
                  value={nameInput}
                  onChange={(e) => setNameInput(e.target.value)}
                  placeholder="اسمك الكامل"
                  className="w-full bg-slate-100 border border-slate-200 rounded-xl p-3 text-slate-900 focus:outline-none focus:border-amber-400"
                />
              </div>

              <div>
                <label className="block text-slate-600 mb-1.5 font-bold">رقم الهاتف الأساسي (واتساب) *</label>
                <input
                  type="tel"
                  required
                  value={phoneInput}
                  onChange={(e) => setPhoneInput(e.target.value)}
                  placeholder="01554826209"
                  className="w-full bg-slate-100 border border-slate-200 rounded-xl p-3 text-slate-900 font-outfit focus:outline-none focus:border-amber-400"
                />
              </div>
            </div>

            <div>
              <label className="block text-slate-600 mb-1.5 font-bold">نبذة أو ملاحظات عنك (Bio / Notes):</label>
              <textarea
                rows={3}
                value={bioInput}
                onChange={(e) => setBioInput(e.target.value)}
                placeholder="أضف أي تفاصيل مفضلة للتوصيل، نوع الهواتف المفضلة، إلخ..."
                className="w-full bg-slate-100 border border-slate-200 rounded-xl p-3 text-slate-900 focus:outline-none focus:border-amber-400"
              />
            </div>

            <button
              type="submit"
              disabled={isSavingPersonal}
              className="px-8 py-3 rounded-xl bg-amber-500 hover:bg-amber-400 text-black font-extrabold text-xs shadow-glow-gold transition-all flex items-center gap-2"
            >
              <Save className="w-4 h-4" />
              <span>{isSavingPersonal ? 'جاري الحفظ...' : 'حفظ التعديلات'}</span>
            </button>
          </form>
        </div>
      )}

      {/* TAB 5: SECURITY (CHANGE EMAIL & PASSWORD) */}
      {activeTab === 'security' && (
        <div className="space-y-6">
          {(user.provider === 'phone' || isSyntheticPhoneEmail(user.email)) ? (
            <div className="p-6 sm:p-8 rounded-3xl bg-white border border-slate-200 shadow-xl space-y-4">
              <div className="flex items-center gap-3 pb-3 border-b border-slate-200">
                <div className="w-10 h-10 rounded-xl bg-emerald-500/10 border border-emerald-500/20 flex items-center justify-center text-emerald-700">
                  <ShieldCheck className="w-5 h-5" />
                </div>
                <div>
                  <h3 className="font-bold text-slate-900 text-sm">حساب تلقائي برقم الهاتف</h3>
                  <p className="text-[11px] text-slate-600">
                    تم فتح هذا الحساب تلقائياً ببيانات طلبك ({user.phone}) دون الحاجة إلى كلمة مرور أو بريد إلكتروني.
                  </p>
                </div>
              </div>
              <button
                type="button"
                onClick={async () => {
                  const res = await logoutAll();
                  if (res.success) {
                    showToast('success', 'تم تسجيل الخروج من جميع الأجهزة المفتوحة بنجاح.');
                    navigate('home');
                  } else {
                    showToast('error', res.error || 'تعذر تنفيذ الخروج من الأجهزة.');
                  }
                }}
                className="px-4 py-2.5 rounded-xl bg-rose-50 hover:bg-rose-100 border border-rose-200 text-rose-700 font-bold text-xs transition-all"
              >
                تسجيل الخروج من جميع الأجهزة
              </button>
            </div>
          ) : (
          <>
          {/* Card A: Change Email */}
          <div className="p-6 sm:p-8 rounded-3xl bg-white border border-slate-200 shadow-xl space-y-4">
            <div className="flex items-center gap-3 pb-3 border-b border-slate-200">
              <div className="w-10 h-10 rounded-xl bg-blue-500/10 border border-blue-500/20 flex items-center justify-center text-blue-700">
                <Mail className="w-5 h-5" />
              </div>
              <div>
                <h3 className="font-bold text-slate-900 text-sm">تغيير البريد الإلكتروني للحساب</h3>
                <p className="text-[11px] text-slate-600">البريد الإلكتروني الحالي: <span className="font-outfit text-slate-900 font-bold">{user.email}</span></p>
              </div>
            </div>

            <form onSubmit={handleChangeEmail} className="space-y-3 max-w-md text-xs font-cairo">
              <div>
                <label className="block text-slate-600 mb-1 font-bold">البريد الإلكتروني الجديد:</label>
                <input
                  type="email"
                  required
                  value={emailInput}
                  onChange={(e) => setEmailInput(e.target.value)}
                  placeholder="new-email@example.com"
                  className="w-full bg-slate-100 border border-slate-200 rounded-xl p-2.5 text-slate-900 font-outfit focus:outline-none focus:border-blue-400"
                />
              </div>

              <button
                type="submit"
                disabled={isChangingEmail}
                className="px-6 py-2.5 rounded-xl bg-blue-500 hover:bg-blue-400 text-on-brand font-bold text-xs shadow-md transition-all"
              >
                {isChangingEmail ? 'جاري التحديث...' : 'تحديث البريد الإلكتروني'}
              </button>
            </form>
          </div>

          {/* Card B: Change Password */}
          <div className="p-6 sm:p-8 rounded-3xl bg-white border border-slate-200 shadow-xl space-y-4">
            <div className="flex items-center gap-3 pb-3 border-b border-slate-200">
              <div className="w-10 h-10 rounded-xl bg-amber-500/10 border border-amber-500/20 flex items-center justify-center text-amber-700">
                <Lock className="w-5 h-5" />
              </div>
              <div>
                <h3 className="font-bold text-slate-900 text-sm">تغيير كلمة المرور (Security & Password)</h3>
                <p className="text-[11px] text-slate-600">احرص على استخدام كلمة مرور قوية تحتوي على أحرف وأرقام لحماية حسابك.</p>
              </div>
            </div>

            <form onSubmit={handleChangePassword} className="space-y-4 max-w-md text-xs font-cairo">
              <div>
                <label className="block text-slate-600 mb-1 font-bold">كلمة المرور الحالية:</label>
                <input
                  type="password"
                  value={oldPassword}
                  onChange={(e) => setOldPassword(e.target.value)}
                  placeholder="••••••••"
                  className="w-full bg-slate-100 border border-slate-200 rounded-xl p-2.5 text-slate-900 font-outfit focus:outline-none focus:border-amber-400"
                />
              </div>

              <div>
                <label className="block text-slate-600 mb-1 font-bold">كلمة المرور الجديدة:</label>
                <input
                  type="password"
                  required
                  value={newPassword}
                  onChange={(e) => setNewPassword(e.target.value)}
                  placeholder="8 أحرف أو أكثر (حروف وأرقام)..."
                  className="w-full bg-slate-100 border border-slate-200 rounded-xl p-2.5 text-slate-900 font-outfit focus:outline-none focus:border-amber-400"
                />
              </div>

              <div>
                <label className="block text-slate-600 mb-1 font-bold">تأكيد كلمة المرور الجديدة:</label>
                <input
                  type="password"
                  required
                  value={confirmPassword}
                  onChange={(e) => setConfirmPassword(e.target.value)}
                  placeholder="أعد إدخال كلمة المرور الجديدة..."
                  className="w-full bg-slate-100 border border-slate-200 rounded-xl p-2.5 text-slate-900 font-outfit focus:outline-none focus:border-amber-400"
                />
              </div>

              <div className="flex flex-wrap items-center gap-3 pt-1">
                <button
                  type="submit"
                  disabled={isChangingPass}
                  className="px-6 py-2.5 rounded-xl bg-amber-500 hover:bg-amber-400 text-black font-extrabold text-xs shadow-glow-gold transition-all"
                >
                  {isChangingPass ? 'جاري التحديث...' : 'تحديث كلمة المرور'}
                </button>
                <button
                  type="button"
                  onClick={async () => {
                    const res = await logoutAll();
                    if (res.success) {
                      showToast('success', 'تم تسجيل الخروج من جميع الأجهزة المفتوحة بنجاح.');
                      navigate('home');
                    } else {
                      showToast('error', res.error || 'تعذر تنفيذ الخروج من الأجهزة.');
                    }
                  }}
                  className="px-4 py-2.5 rounded-xl bg-rose-50 hover:bg-rose-100 border border-rose-200 text-rose-700 font-bold text-xs transition-all"
                >
                  تسجيل الخروج من جميع الأجهزة
                </button>
              </div>
            </form>
          </div>
          </>
          )}
        </div>
      )}

      {/* TAB 6: DANGER ZONE (DELETE ACCOUNT) */}
      {activeTab === 'danger' && (
        <div className="p-6 sm:p-8 rounded-3xl bg-rose-500/10 border border-rose-500/30 shadow-2xl space-y-4">
          <div className="flex items-center gap-3">
            <div className="w-12 h-12 rounded-2xl bg-rose-500/20 border border-rose-500/30 flex items-center justify-center text-rose-700">
              <AlertTriangle className="w-6 h-6" />
            </div>
            <div>
              <h3 className="font-black text-rose-700 text-base">منطقة الخطر: حذف الحساب نهائياً</h3>
              <p className="text-xs text-slate-600 mt-0.5">حذف حسابك سيؤدي إلى مسح جميع بياناتك المحفوظة وعناوين التوصيل بشكل نهائي من قاعدة البيانات.</p>
            </div>
          </div>

          <div className="p-4 rounded-2xl bg-slate-100 border border-rose-500/20 text-xs text-slate-600 space-y-2">
            <p className="font-bold text-rose-700">ماذا يحدث عند حذف حسابك؟</p>
            <ul className="list-disc list-inside space-y-1 text-[11px] text-slate-600">
              <li>سيتم إزالة حسابك نهائياً من قاعدة بيانات Neon PostgreSQL.</li>
              <li>سيتم مسح جميع عناوين الشحن المسجلة لك.</li>
              <li>لن تتمكن من استرجاع هذا الحساب مجدداً بنفس الصلاحيات.</li>
            </ul>
          </div>

          <button
            onClick={() => setShowDeleteModal(true)}
            className="px-6 py-3 rounded-xl bg-rose-600 hover:bg-rose-600 text-on-brand font-extrabold text-xs flex items-center gap-2 shadow-lg shadow-rose-900/30 transition-all"
          >
            <Trash2 className="w-4 h-4" />
            <span>طلب حذف الحساب وإخفاء الهوية نهائياً</span>
          </button>

          <div className="pt-4 border-t border-rose-500/20 space-y-3">
            <h4 className="font-bold text-slate-900 text-sm">حقوق بياناتك (DSAR &amp; إلغاء الاشتراك)</h4>
            <p className="text-xs text-slate-600">
              يمكنك تنزيل نسخة JSON من بياناتك المسجلة وطلباتك في أي وقت، أو إيقاف رسائل التسويق وتخصيص الذكاء الاصطناعي بضغطة واحدة.
            </p>
            <div className="flex flex-wrap gap-2">
              <button
                type="button"
                onClick={async () => {
                  const res = await neonDb.exportMyData();
                  if (!res.success || !res.data) {
                    showToast('error', res.error || 'تعذر تصدير بياناتك.');
                    return;
                  }
                  const blob = new Blob([JSON.stringify(res.data, null, 2)], { type: 'application/json;charset=utf-8' });
                  const url = URL.createObjectURL(blob);
                  const link = document.createElement('a');
                  link.href = url;
                  link.download = `joe-store-my-data-${new Date().toISOString().slice(0, 10)}.json`;
                  document.body.appendChild(link);
                  link.click();
                  link.remove();
                  URL.revokeObjectURL(url);
                  showToast('success', 'تم تصدير نسخة بياناتك الكاملة بنجاح.');
                }}
                className="px-4 py-2.5 rounded-xl bg-white border border-slate-300 hover:bg-slate-50 text-slate-900 font-bold text-xs"
              >
                عرض وتصدير بياناتي (JSON / DSAR)
              </button>
              <button
                type="button"
                onClick={async () => {
                  const res = await neonDb.updateConsentPreferences({ marketing_opt_in: false, ai_training_opt_in: false });
                  if (res.success) {
                    if (res.user) await updateProfile(res.user);
                    showToast('success', 'تم إلغاء الاشتراك من الرسائل التسويقية وتخصيص الذكاء الاصطناعي.');
                  } else {
                    showToast('error', res.error || 'تعذر تحديث التفضيلات.');
                  }
                }}
                className="px-4 py-2.5 rounded-xl bg-amber-50 border border-amber-300 hover:bg-amber-100 text-amber-900 font-bold text-xs"
              >
                إلغاء الاشتراك التسويقي بضغطة واحدة
              </button>
            </div>
          </div>
        </div>
      )}

      {/* Delete Confirmation Modal */}
      {showDeleteModal && (
        <div className="fixed inset-0 z-50 bg-black/85 backdrop-blur-sm flex items-center justify-center p-4">
          <div role="dialog" aria-modal="true" aria-label="تأكيد نهائي لحذف الحساب" className="w-full max-w-md bg-white border border-rose-500/40 rounded-3xl p-6 text-slate-900 shadow-2xl space-y-4">
            <div className="flex items-center justify-between border-b border-slate-200 pb-3">
              <h3 className="font-bold text-sm text-rose-700 flex items-center gap-2">
                <AlertTriangle className="w-5 h-5" />
                <span>تأكيد نهائي لحذف الحساب</span>
              </h3>
              <button onClick={() => setShowDeleteModal(false)} className="text-slate-600 hover:text-slate-900">✕</button>
            </div>

            <p className="text-xs text-slate-600 leading-relaxed">
              لتأكيد الحذف النهائي، يرجى كتابة كلمة <strong className="text-rose-700 font-bold">حذف</strong> في المربع التالي ثم اضغط على زر التأكيد:
            </p>

            <input
              type="text"
              value={deleteConfirmText}
              onChange={(e) => setDeleteConfirmText(e.target.value)}
              placeholder="اكتب: حذف"
              className="w-full bg-slate-100 border border-rose-500/40 rounded-xl p-2.5 text-center text-slate-900 font-bold text-sm focus:outline-none focus:border-rose-400"
            />

            <div className="flex justify-end gap-2 pt-2">
              <button
                onClick={() => setShowDeleteModal(false)}
                className="px-4 py-2 rounded-xl bg-slate-100 text-slate-600 text-xs font-bold"
              >
                إلغاء التراجع
              </button>
              <button
                onClick={handleDeleteAccount}
                disabled={isDeleting || (deleteConfirmText !== 'حذف' && deleteConfirmText !== 'DELETE')}
                className={`px-5 py-2 rounded-xl text-xs font-bold transition-all ${
                  deleteConfirmText === 'حذف' || deleteConfirmText === 'DELETE'
                    ? 'bg-rose-600 hover:bg-rose-500 text-slate-900 shadow-lg'
                    : 'bg-rose-900/30 text-rose-700/40 cursor-not-allowed'
                }`}
              >
                {isDeleting ? 'جاري الحذف...' : 'تأكيد الحذف نهائياً'}
              </button>
            </div>
          </div>
        </div>
      )}
      <InvoiceModal
        order={invoiceOrder}
        settings={settings}
        onClose={() => setInvoiceOrder(null)}
      />
        </div>
      </div>
    </div>
  );
};
