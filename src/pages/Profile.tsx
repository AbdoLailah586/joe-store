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
import { egyptianGovernorates, findAddressGovernorate } from '../data/governorates';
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
  const { t, formatPrice, language, setLanguage, isRTL } = useLanguage();
  const ar = language === 'ar';
  const { openDetails } = useDetails();
  const inspectOrder = (order: import('../types').Order) => openDetails(orderDetail(order, formatPrice, p => openDetails(productDetail(p, language, formatPrice)), language));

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
  const [newTitle, setNewTitle] = useState(ar ? 'المنزل' : 'Home');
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
        <h2 className="text-xl font-bold text-slate-900">{ar ? 'تسجيل الدخول مطلوب' : 'Sign In Required'}</h2>
        <p className="text-xs text-slate-600">{ar ? 'يرجى تسجيل الدخول أو إنشاء حساب لعرض ملفك وطلباتك.' : 'Please sign in or create an account to view your profile and orders.'}</p>
        <button
          onClick={() => navigate('home')}
          className="px-6 py-2.5 rounded-xl bg-amber-500 hover:bg-amber-400 text-black font-bold text-xs shadow-glow-gold transition-all"
        >
          {ar ? 'العودة للرئيسية' : 'Back to Home'}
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
        showToast('success', ar ? 'تم حفظ وتحديث بيانات حسابك بنجاح في قاعدة البيانات.' : 'Your profile details were updated successfully.');
      } else {
        showToast('error', res.error || (ar ? 'تعذر تحديث البيانات.' : 'Failed to update profile.'));
      }
    } catch (err: any) {
      showToast('error', err.message || (ar ? 'حدث خطأ أثناء الحفظ.' : 'An error occurred while saving.'));
    } finally {
      setIsSavingPersonal(false);
    }
  };

  // 2. Handle Change Password
  const handleChangePassword = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!newPassword || newPassword.length < 8 || !/[A-Za-z\u0600-\u06FF]/.test(newPassword) || !/\d/.test(newPassword)) {
      showToast('error', ar ? 'يجب أن تتكون كلمة المرور الجديدة من 8 أحرف على الأقل وتحتوي على حروف وأرقام.' : 'New password must be at least 8 characters and include letters and digits.');
      return;
    }
    if (newPassword !== confirmPassword) {
      showToast('error', ar ? 'كلمة المرور الجديدة غير متطابقة مع تأكيد كلمة المرور.' : 'New password and confirmation do not match.');
      return;
    }

    setIsChangingPass(true);
    try {
      const res = await changePassword(oldPassword, newPassword);
      if (res.success) {
        showToast('success', ar ? 'تم تحديث كلمة المرور الخاصة بك بنجاح!' : 'Your password has been updated successfully!');
        setOldPassword('');
        setNewPassword('');
        setConfirmPassword('');
      } else {
        showToast('error', res.error || (ar ? 'فشل تحديث كلمة المرور.' : 'Failed to update password.'));
      }
    } catch (err: any) {
      showToast('error', err.message || (ar ? 'حدث خطأ أثناء تغيير كلمة المرور.' : 'Error changing password.'));
    } finally {
      setIsChangingPass(false);
    }
  };

  // 3. Handle Change Email
  const handleChangeEmail = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!emailInput || !emailInput.includes('@')) {
      showToast('error', ar ? 'يرجى إدخال بريد إلكتروني صحيح.' : 'Please enter a valid email address.');
      return;
    }
    if (emailInput.trim().toLowerCase() === user.email.toLowerCase()) {
      showToast('error', ar ? 'هذا هو بريدك الإلكتروني الحالي بالفعل.' : 'This is already your current email.');
      return;
    }

    setIsChangingEmail(true);
    try {
      const res = await updateEmail(emailInput);
      if (res.success) {
        showToast('success', ar ? 'تم تعديل البريد الإلكتروني لحسابك بنجاح!' : 'Your account email has been updated!');
      } else {
        showToast('error', res.error || (ar ? 'فشل تحديث البريد الإلكتروني.' : 'Failed to update email.'));
      }
    } catch (err: any) {
      showToast('error', err.message || (ar ? 'حدث خطأ.' : 'An error occurred.'));
    } finally {
      setIsChangingEmail(false);
    }
  };

  // 4. Handle Delete Account
  const handleDeleteAccount = async () => {
    if (deleteConfirmText !== 'حذف' && deleteConfirmText !== 'DELETE') {
      showToast('error', ar ? 'يرجى كتابة كلمة "حذف" في المربع لتأكيد الحذف.' : 'Please type "DELETE" in the box to confirm deletion.');
      return;
    }

    if (user.email?.toLowerCase() === 'abdolailah586@gmail.com') {
      showToast('error', ar ? 'لا يمكن حذف الحساب الرئيسي للمالك (abdolailah586@gmail.com).' : 'Cannot delete the primary owner account (abdolailah586@gmail.com).');
      setShowDeleteModal(false);
      return;
    }

    setIsDeleting(true);
    try {
      const res = await deleteAccount();
      if (res.success) {
        navigate('home');
      } else {
        showToast('error', res.error || (ar ? 'تعذر حذف الحساب.' : 'Could not delete account.'));
        setIsDeleting(false);
      }
    } catch (err: any) {
      showToast('error', err.message || (ar ? 'حدث خطأ أثناء محاولة حذف الحساب.' : 'Error attempting to delete account.'));
      setIsDeleting(false);
    }
  };

  // 5. Handle Add Address
  const handleAddAddress = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!newCity.trim() || !newDelivery.district?.trim() || !newDelivery.street?.trim()) return;
    if (!isGoogleMapsUrl(newDelivery.google_maps_url || '')) { showToast('error', ar ? 'يرجى إدخال رابط صحيح من Google Maps.' : 'Please enter a valid Google Maps link.'); return; }
    setIsSavingAddress(true);
    try {
      const result = await addAddress({ ...newDelivery, extra_details: newDetails,
        postal_code: newDelivery.postal_code ? normalizeDigits(newDelivery.postal_code) : undefined,
        title: newTitle.trim() || (ar ? 'المنزل' : 'Home'), governorate: newGov, city: newCity.trim(),
        details: buildAddressDetails(newDelivery, newDetails), isDefault: user.addresses.length === 0
      });
      if (!result.success) { showToast('error', result.error || (ar ? 'تعذّر حفظ العنوان.' : 'Could not save address.')); return; }
      setShowAddressForm(false); setNewDetails(''); setNewCity(''); setNewDelivery({ address_type: 'home' });
      showToast('success', ar ? 'تم حفظ عنوانك بكل تفاصيله.' : 'Your address has been saved.');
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
              <h3 className="font-black text-amber-700 text-xs sm:text-sm">{isAdmin ? (ar ? 'حساب مدير كامل' : 'Full Admin Account') : (ar ? 'لديك أقسام مسموحة في لوحة الإدارة' : 'Permitted Admin Sections')}</h3>
              <p className="text-[11px] text-slate-600">{isAdmin ? (ar ? 'يمكنك إدارة المتجر وتحديد صلاحيات المستخدمين.' : 'Manage the store and configure team permissions.') : (ar ? 'افتح لوحة الإدارة للوصول للأقسام التي حددها لك المدير.' : 'Open the admin dashboard to access your assigned sections.')}</p>
            </div>
          </div>
          <button
            onClick={() => navigate('admin')}
            className="px-4 py-2 rounded-xl bg-amber-500 hover:bg-amber-400 text-black font-extrabold text-xs flex items-center gap-1.5 shadow-md transition-all flex-shrink-0"
          >
            <LayoutDashboard className="w-4 h-4" />
            <span>{ar ? 'فتح لوحة التحكم الإدارية ←' : 'Open Admin Dashboard →'}</span>
          </button>
        </div>
      )}

      {/* 1. Header Profile Banner */}
      <div className="p-6 sm:p-8 rounded-3xl bg-white border border-amber-500/30 shadow-2xl flex flex-col sm:flex-row items-center justify-between gap-6 relative overflow-hidden">
        <div className={`flex flex-col sm:flex-row items-center gap-5 text-center ${isRTL ? 'sm:text-right' : 'sm:text-left'}`}>
          <div className="relative group">
            <img
              src={user.avatar || PRESET_AVATARS[0]}
              alt=""
              className="w-20 h-20 rounded-full object-cover border-2 border-amber-400 shadow-glow-gold"
            />
            <button
              onClick={() => { setActiveTab('personal'); setShowAvatarPicker(true); }}
              className="absolute inset-0 bg-white/90 rounded-full flex items-center justify-center opacity-0 group-hover:opacity-100 transition-opacity text-amber-700"
              title={ar ? 'تغيير الصورة الرمزية' : 'Change Avatar'}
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
                  <span>{ar ? 'مسؤول المتجر (Admin)' : 'Store Admin'}</span>
                </span>
              ) : (
                <span className="px-2.5 py-0.5 rounded-full bg-blue-500/20 text-blue-700 text-[10px] font-bold border border-blue-500/30">
                  {ar ? 'عميل مميز (VIP)' : 'VIP Customer'}
                </span>
              )}

              <span className="px-2 py-0.5 rounded-md bg-slate-100 text-slate-600 text-[10px] font-outfit">
                {user.provider === 'google'
                  ? 'Google Auth'
                  : (user.provider === 'phone' || isSyntheticPhoneEmail(user.email))
                    ? (ar ? 'حساب سريع برقم الهاتف' : 'Quick Phone Account')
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
                <span>{user.phone || (ar ? 'لم يسجل هاتف' : 'No phone added')}</span>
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
            <span>{ar ? 'تسجيل الخروج' : 'Sign Out'}</span>
          </button>
        </div>
      </div>

      <div className="grid lg:grid-cols-[230px_minmax(0,1fr)] gap-6 items-start">
        <aside className="bg-white rounded-2xl border border-slate-200 p-3 lg:sticky" style={{ top: 'calc(var(--store-header-height, 160px) + 16px)' }}>
          <h2 className="font-bold px-3 py-2 text-sm">{ar ? 'حسابي' : 'My Account'}</h2>
          <nav aria-label={ar ? 'إعدادات الحساب' : 'Account Settings'} className="grid grid-cols-2 sm:grid-cols-3 lg:grid-cols-1 gap-1">{([
            ['personal', ar ? 'الملف الشخصي' : 'Personal Info', UserIcon],
            ['addresses', ar ? 'العناوين' : 'Addresses', MapPin],
            ['preferences', ar ? 'اللغة والتفضيلات' : 'Language & Preferences', Sparkles],
            ['security', ar ? 'الأمان' : 'Security', Lock],
            ['danger', ar ? 'إدارة الحساب' : 'Account Privacy & Deletion', AlertTriangle],
            ['orders', ar ? 'سجل المشتريات' : 'Order History', ShoppingBag],
            ['payments', ar ? 'مدفوعاتي' : 'My Payments', FileText],
            ['warranties', ar ? 'الضمانات' : 'Warranties', ShieldCheck]
          ] as const).map(([key,title,Icon]) => <button key={key} onClick={() => setActiveTab(key)} aria-current={activeTab === key ? 'page' : undefined} className={`flex items-center gap-3 p-3 rounded-xl text-sm text-start ${activeTab === key ? 'bg-amber-50 text-amber-900 font-bold' : 'text-slate-600 hover:bg-slate-50'}`}><Icon className="w-4 h-4 shrink-0" />{title}</button>)}</nav>
          {settings.points_settings?.enabled !== false && (
            <button onClick={() => navigate('points')} className="block px-3 py-3 text-sm font-bold text-amber-700">{ar ? 'نقاطي ومكافآتي' : 'Points & Rewards'}</button>
          )}
          <button onClick={() => navigate('wishlist',undefined,{category:'all',search:''})} className="block px-3 py-3 text-sm text-slate-700">{ar ? 'المفضلة' : 'Wishlist'}</button><button onClick={() => navigate('recent',undefined,{category:'all',search:''})} className="block px-3 py-3 text-sm text-slate-700">{ar ? 'شاهدتها مؤخرًا' : 'Recently Viewed'}</button><button onClick={() => navigate('finder')} className="block px-3 py-3 text-sm text-slate-700">{ar ? 'اختياراتي ومساعد الشراء' : 'My Picks & Finder'}</button>
        </aside>
        <div className="min-w-0 space-y-5">
          {activeTab === 'preferences' && <section className="p-6 rounded-2xl bg-white border border-slate-200 space-y-5"><h2 className="text-lg font-bold">{ar ? 'اللغة وتفضيلات التسوق' : 'Language & Shopping Preferences'}</h2><label className="block text-sm">{ar ? 'لغة العرض' : 'Display Language'}<select className="block mt-2 w-full border border-slate-300 rounded-xl p-3 bg-white" value={language} onChange={e => setLanguage(e.target.value as any)}><option value="ar">العربية</option><option value="en">English</option></select></label><p className="text-sm text-slate-600">{ar ? 'اللغة والمفضلة وسجل المشاهدة محفوظة في هذا المتصفح. يمكنك ضبط ميزانيتك واهتماماتك في مساعد الشراء.' : 'Language, wishlist, and browsing history are saved in this browser. Configure your budget and interests in the Smart Finder.'}</p><button onClick={() => navigate('finder')} className="px-4 py-3 rounded-xl bg-amber-500 text-black font-bold">{ar ? 'ضبط اختياراتي' : 'Configure My Picks'}</button></section>}
          {activeTab === 'payments' && <section className="space-y-3"><div className="p-5 rounded-2xl bg-white border border-slate-200"><h2 className="text-lg font-bold">{ar ? 'سجل المدفوعات' : 'Payments History'}</h2><p className="mt-2 text-sm text-slate-600">{ar ? 'حالة الدفع المسجلة لكل طلب؛ التحويل يحتاج مراجعة المحل قبل اعتباره مؤكدًا.' : 'Recorded payment status for each order; manual transfers require store verification.'}</p></div>{userOrders.length ? userOrders.map(o => <div key={o.id} className="p-4 bg-white border border-slate-200 rounded-2xl flex flex-wrap gap-4 justify-between text-sm"><button type="button" className="detail-info-button font-bold" onClick={() => inspectOrder(o)}>#{o.order_number}</button><span>{o.payment_method === 'cod' ? (ar ? 'عند الاستلام' : 'Cash on Delivery') : o.payment_method === 'instapay' ? 'InstaPay' : o.payment_method === 'vodafone_cash' ? 'Vodafone Cash' : o.payment_method === 'credit_card' ? (ar ? 'بطاقة بنكية' : 'Credit / Debit Card') : (ar ? 'طريقة أخرى' : 'Other method')}</span><span>{o.payment_status === 'verified' ? (ar ? 'مؤكد من المحل' : 'Verified') : o.payment_status === 'paid' ? (ar ? 'مسجل كمدفوع' : 'Paid') : (ar ? 'غير مدفوع' : 'Pending / Unpaid')}</span><strong>{formatPrice(o.total)}</strong></div>) : <p className="p-6 bg-white rounded-2xl border border-slate-200 text-slate-600">{ar ? 'لا توجد مدفوعات مرتبطة بطلباتك حتى الآن.' : 'No payments linked to your orders yet.'}</p>}</section>}

      {/* TAB 1: ORDERS */}
      {activeTab === 'orders' && (
        <div className="space-y-4">
          {userOrders.length === 0 ? (
            <div className="p-12 text-center rounded-3xl bg-white border border-slate-200 space-y-3">
              <ShoppingBag className="w-12 h-12 text-slate-500 mx-auto" />
              <h3 className="font-bold text-slate-900 text-base">{ar ? 'لا توجد طلبات سابقة حتى الآن' : 'No previous orders yet'}</h3>
              <p className="text-xs text-slate-600">{ar ? 'استكشف أحدث الهواتف والإكسسوارات وسجل طلبك الأول!' : 'Explore our latest phones and accessories and place your first order!'}</p>
              <button
                onClick={() => navigate('catalog')}
                className="px-6 py-2.5 rounded-xl bg-amber-500 hover:bg-amber-400 text-black font-bold text-xs shadow-glow-gold"
              >
                {ar ? 'تصفح المنتجات الآن' : 'Browse Products'}
              </button>
            </div>
          ) : (
            userOrders.map((ord) => {
              const govObj = findAddressGovernorate(ord.governorate);
              const govLabel = ar ? (govObj?.name_ar || ord.governorate) : (govObj?.name_en || ord.governorate);
              const cityObj = govObj?.cities.find(c => c.name_ar === ord.city);
              const cityLabel = ar ? (cityObj?.name_ar || ord.city) : (cityObj?.name_en || ord.city);
              return (
              <div key={ord.id} className="p-6 rounded-3xl bg-white border border-slate-200 space-y-4 shadow-xl">
                <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-3 pb-3 border-b border-slate-200">
                  <div className="flex items-center gap-3">
                    <button type="button" onClick={() => inspectOrder(ord)} className="detail-info-button font-bold text-slate-900 font-outfit text-base">#{ord.order_number}</button>
                    <span className="px-2.5 py-0.5 rounded-full text-xs font-bold bg-amber-500/20 text-amber-700 border border-amber-500/30">
                      {ord.order_status === 'pending' && (ar ? 'قيد المراجعة' : 'Pending Review')}
                      {ord.order_status === 'confirmed' && (ar ? 'تم التأكيد' : 'Confirmed')}
                      {ord.order_status === 'shipped' && (ar ? 'تم الشحن' : 'Shipped')}
                      {ord.order_status === 'delivered' && (ar ? 'تم التوصيل بنجاح' : 'Delivered')}
                      {ord.order_status === 'cancelled' && (ar ? 'ملغي' : 'Cancelled')}
                    </span>
                    <span className="text-xs text-slate-600 font-outfit">
                      {new Date(ord.created_at).toLocaleDateString(ar ? 'ar-EG-u-nu-latn' : 'en-US')}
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
                          <button type="button" className="detail-info-button text-start font-bold text-slate-900 block" onClick={() => openDetails(productDetail(it.product, language, formatPrice))}>{ar ? (it.product.name_ar || it.product.name_en) : (it.product.name_en || it.product.name_ar)}</button>
                          <span className="text-[10px] text-slate-600">{[it.selected_storage || it.product.storage, ar ? (it.selected_color || it.product.color_ar) : (it.selected_color || it.product.color_en)].filter(Boolean).join(' • ')}</span>
                        </div>
                      </div>
                      <span className="font-outfit font-bold">{formatPrice(it.product.price * it.quantity)}</span>
                    </div>
                  ))}
                </div>

                <div className="pt-3 border-t border-slate-200 flex flex-wrap items-center justify-between gap-2 text-xs">
                  <span className="text-slate-600">{ar ? 'التوصيل إلى:' : 'Deliver to:'} {[govLabel, cityLabel].filter(Boolean).join(' - ')}</span>
                  <div className="flex items-center gap-3">
                    <button
                      type="button"
                      onClick={() => setInvoiceOrder(ord)}
                      className="px-3 py-1.5 rounded-lg bg-slate-900 hover:bg-slate-800 text-amber-400 font-bold inline-flex items-center gap-1"
                    >
                      <FileText className="w-3.5 h-3.5" />
                      <span>{ar ? 'الفاتورة الإلكترونية (QR)' : 'E-Invoice (QR)'}</span>
                    </button>
                    <button
                      onClick={() => navigate('track-order')}
                      className="text-amber-700 hover:underline flex items-center gap-1 font-bold"
                    >
                      <span>{ar ? 'تتبع مسار الشحنة' : 'Track Shipment'}</span>
                      <ExternalLink className="w-3.5 h-3.5" />
                    </button>
                  </div>
                </div>
              </div>
              );
            })
          )}
        </div>
      )}

      {/* TAB 2: SAVED ADDRESSES */}
      {activeTab === 'addresses' && (
        <div className="space-y-4">
          <div className="flex items-center justify-between">
            <div>
              <h3 className="font-bold text-sm text-slate-900">{ar ? 'دفتر عناوين الشحن' : 'Saved Shipping Addresses'}</h3>
              <p className="text-[11px] text-slate-600">{ar ? 'احفظ عناوينك المفضلة (المنزل، العمل) لتسريع الشحن بضغطة زر واحدة.' : 'Save your favorite addresses (Home, Work) for one-click checkout.'}</p>
            </div>
            <button
              onClick={() => setShowAddressForm(!showAddressForm)}
              className="px-4 py-2 rounded-xl bg-amber-500 hover:bg-amber-400 text-black font-bold text-xs flex items-center gap-1.5 shadow-glow-gold"
            >
              <Plus className="w-4 h-4" />
              <span>{ar ? 'إضافة عنوان جديد' : 'Add New Address'}</span>
            </button>
          </div>

          {showAddressForm && (
            <form onSubmit={handleAddAddress} className="p-6 rounded-3xl bg-white border border-amber-500/40 space-y-4 text-xs">
              <h4 className="font-bold text-slate-900 text-sm">{ar ? 'بيانات العنوان الجديد' : 'New Address Details'}</h4>
              <div className="grid grid-cols-1 sm:grid-cols-3 gap-3">
                <div>
                  <label className="block text-slate-600 mb-1">{ar ? 'تسمية العنوان:' : 'Address Label:'}</label>
                  <input
                    type="text"
                    value={newTitle}
                    onChange={(e) => setNewTitle(e.target.value)}
                    placeholder={ar ? 'المنزل، العمل، إلخ' : 'Home, Work, etc.'}
                    className="w-full bg-slate-100 border border-slate-200 rounded-xl p-2.5 text-slate-900"
                  />
                </div>
                <div>
                  <label className="block text-slate-600 mb-1">{ar ? 'المحافظة:' : 'Governorate:'}</label>
                  <select
                    value={newGov}
                    onChange={(e) => { setNewGov(e.target.value); setNewCity(''); }}
                    className="w-full bg-slate-100 border border-slate-200 rounded-xl p-2.5 text-slate-900"
                  >
                    {egyptianGovernorates.map(g => (
                      <option key={g.id} value={g.name_ar}>{ar ? g.name_ar : (g.name_en || g.name_ar)}</option>
                    ))}
                  </select>
                </div>
                <div>
                  <label className="block text-slate-600 mb-1">{ar ? 'المدينة / الحي:' : 'City / Area:'}</label>
                  <input
                    type="text"
                    required aria-label={ar ? 'المدينة / المركز' : 'City / Area'} value={newCity}
                    onChange={(e) => setNewCity(e.target.value)}
                    placeholder={ar ? 'المنصورة، طلخا، ميت غمر...' : 'Mansoura, Talkha, Mit Ghamr...'}
                    className="w-full bg-slate-100 border border-slate-200 rounded-xl p-2.5 text-slate-900"
                  />
                </div>
              </div>

              <DetailedAddressFields value={newDelivery} onChange={setNewDelivery} language={language} showMap />
              <div>
                <label className="block text-slate-600 mb-1">{ar ? 'تفاصيل إضافية (اختياري):' : 'Additional Details (Optional):'}</label>
                <input
                  type="text"
                  maxLength={500}
                  value={newDetails}
                  onChange={(e) => setNewDetails(e.target.value)}
                  placeholder={ar ? 'الشارع، رقم العمارة، الشقة، علامة مميزة' : 'Street, building number, apartment, landmark'}
                  className="w-full bg-slate-100 border border-slate-200 rounded-xl p-2.5 text-slate-900"
                />
              </div>

              <div className="flex justify-end gap-2 pt-2">
                <button
                  type="button"
                  onClick={() => setShowAddressForm(false)}
                  className="px-4 py-2 rounded-xl bg-slate-100 text-slate-600"
                >
                  {ar ? 'إلغاء' : 'Cancel'}
                </button>
                <button
                  type="submit"
                  disabled={isSavingAddress}
                  className="px-5 py-2 rounded-xl bg-amber-500 text-black font-bold"
                >
                  {isSavingAddress ? (ar ? 'جاري حفظ العنوان…' : 'Saving address…') : (ar ? 'حفظ العنوان' : 'Save Address')}
                </button>
              </div>
            </form>
          )}

          <div className="grid grid-cols-1 sm:grid-cols-2 gap-4">
            {user.addresses.map((addr) => {
              const g = findAddressGovernorate(addr.governorate);
              const gLabel = ar ? (g?.name_ar || addr.governorate) : (g?.name_en || addr.governorate);
              const cObj = g?.cities.find(c => c.name_ar === addr.city);
              const cLabel = ar ? (cObj?.name_ar || addr.city) : (cObj?.name_en || addr.city);
              return (
              <div key={addr.id} className="p-5 rounded-2xl bg-white border border-slate-200 space-y-2 relative shadow-lg">
                <div className="flex items-center justify-between">
                  <div className="flex items-center gap-2">
                    <MapPin className="w-4 h-4 text-amber-700" />
                    <strong className="text-slate-900 text-xs">{addr.title}</strong>
                    {addr.isDefault && (
                      <span className="px-2 py-0.2 rounded bg-emerald-500/20 text-emerald-700 text-[10px] font-bold">
                        {ar ? 'افتراضي' : 'Default'}
                      </span>
                    )}
                  </div>
                  <button
                    onClick={async () => { const result = await deleteAddress(addr.id); showToast(result.success ? 'success' : 'error', result.success ? (ar ? 'تم حذف العنوان بنجاح.' : 'Address deleted.') : result.error || (ar ? 'تعذّر حذف العنوان.' : 'Could not delete address.')); }}
                    className="text-slate-500 hover:text-rose-700 p-1 transition-colors"
                    title={ar ? 'حذف العنوان' : 'Delete Address'}
                  >
                    <Trash2 className="w-3.5 h-3.5" />
                  </button>
                </div>
                <p className="text-xs text-slate-900 font-bold">{[gLabel, cLabel].filter(Boolean).join(' - ')}</p>
                <p className="text-xs text-slate-600">{formatDeliveryAddress({ ...addr, governorate: undefined, city: undefined })}</p>
              </div>
              );
            })}
          </div>
        </div>
      )}

      {activeTab === 'warranties' && <section className="space-y-4"><h2 className="text-lg font-bold">{ar ? 'ضمان المنتجات في طلباتك المسلّمة' : 'Product Warranties on Delivered Orders'}</h2><p className="text-sm text-slate-600">{ar ? 'نعرض المدة المسجلة للمنتج فقط. تاريخ بدء الضمان وتغطيته يُراجعان مع فاتورتك والمحل.' : 'Displays the registered warranty duration per product. Start date and coverage follow your invoice and store terms.'}</p>{userOrders.filter(o => o.order_status === 'delivered').flatMap(o => o.items.filter(i => i.product.warranty_months > 0).map((item, index) => <InfoButton key={`${o.id}-${index}`} className="w-full text-start rounded-xl bg-white border border-slate-200 p-4" details={{ ...productDetail(item.product, language, formatPrice), facts: [...(productDetail(item.product, language, formatPrice).facts || []), { label: ar ? 'الطلب' : 'Order', value: `#${o.order_number}` }] }}><strong className="block">{ar ? (item.product.name_ar || item.product.name_en) : (item.product.name_en || item.product.name_ar)}</strong><span className="block mt-2 text-sm">{ar ? `ضمان مسجل: ${item.product.warranty_months} شهر · طلب #${o.order_number}` : `Registered warranty: ${item.product.warranty_months} months · Order #${o.order_number}`}</span></InfoButton>))}{!userOrders.some(o => o.order_status === 'delivered' && o.items.some(i => i.product.warranty_months > 0)) && <p className="p-5 rounded-xl bg-white border border-slate-200 text-sm text-slate-600">{ar ? 'لا توجد منتجات بضمان مسجل ضمن طلباتك المسلّمة حاليًا.' : 'No products with registered warranties in your delivered orders yet.'}</p>}</section>}

      {/* TAB 4: PERSONAL INFO & AVATAR PICKER */}
      {activeTab === 'personal' && (
        <div className="p-6 sm:p-8 rounded-3xl bg-white border border-slate-200 shadow-2xl space-y-6">
          <div className="border-b border-slate-200 pb-4">
            <h3 className="font-bold text-slate-900 text-base">{ar ? 'تعديل الملف الشخصي والبيانات الإضافية' : 'Edit Profile & Account Info'}</h3>
            <p className="text-xs text-slate-600 mt-1">{ar ? 'خصص اسمك، صورة حسابك، رقم هاتفك للتواصل السريع ومعلومات التوصيل.' : 'Customize your name, avatar, contact phone, and delivery notes.'}</p>
          </div>

          <form onSubmit={handleSavePersonalInfo} className="space-y-6 text-xs font-cairo max-w-2xl">
            {/* Avatar Selection */}
            <div>
              <label className="block text-slate-600 mb-2 font-bold">{ar ? 'الصورة الرمزية للحساب (Avatar):' : 'Account Avatar:'}</label>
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
                  placeholder={ar ? 'أو ضع رابط صورة خارجي مخصص (URL)...' : 'Or paste a custom image URL...'}
                  className="w-full bg-slate-100 border border-slate-200 rounded-xl p-2.5 text-slate-900 font-mono text-xs focus:outline-none focus:border-amber-400"
                />
              </div>
            </div>

            <div className="grid grid-cols-1 sm:grid-cols-2 gap-4">
              <div>
                <label className="block text-slate-600 mb-1.5 font-bold">{ar ? 'الاسم الكامل *' : 'Full Name *'}</label>
                <input
                  type="text"
                  required
                  value={nameInput}
                  onChange={(e) => setNameInput(e.target.value)}
                  placeholder={ar ? 'اسمك الكامل' : 'Your full name'}
                  className="w-full bg-slate-100 border border-slate-200 rounded-xl p-3 text-slate-900 focus:outline-none focus:border-amber-400"
                />
              </div>

              <div>
                <label className="block text-slate-600 mb-1.5 font-bold">{ar ? 'رقم الهاتف الأساسي (واتساب) *' : 'Primary Phone (WhatsApp) *'}</label>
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
              <label className="block text-slate-600 mb-1.5 font-bold">{ar ? 'نبذة أو ملاحظات عنك (Bio / Notes):' : 'Bio / Delivery Preferences:'}</label>
              <textarea
                rows={3}
                value={bioInput}
                onChange={(e) => setBioInput(e.target.value)}
                placeholder={ar ? 'أضف أي تفاصيل مفضلة للتوصيل، نوع الهواتف المفضلة، إلخ...' : 'Add preferred delivery notes, favorite devices, etc...'}
                className="w-full bg-slate-100 border border-slate-200 rounded-xl p-3 text-slate-900 focus:outline-none focus:border-amber-400"
              />
            </div>

            <button
              type="submit"
              disabled={isSavingPersonal}
              className="px-8 py-3 rounded-xl bg-amber-500 hover:bg-amber-400 text-black font-extrabold text-xs shadow-glow-gold transition-all flex items-center gap-2"
            >
              <Save className="w-4 h-4" />
              <span>{isSavingPersonal ? (ar ? 'جاري الحفظ...' : 'Saving...') : (ar ? 'حفظ التعديلات' : 'Save Changes')}</span>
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
                  <h3 className="font-bold text-slate-900 text-sm">{ar ? 'حساب تلقائي برقم الهاتف' : 'Automatic Phone Account'}</h3>
                  <p className="text-[11px] text-slate-600">
                    {ar
                      ? `تم فتح هذا الحساب تلقائياً ببيانات طلبك (${user.phone}) دون الحاجة إلى كلمة مرور أو بريد إلكتروني.`
                      : `This account was created automatically from your order (${user.phone}) without needing an email or password.`}
                  </p>
                </div>
              </div>
              <button
                type="button"
                onClick={async () => {
                  const res = await logoutAll();
                  if (res.success) {
                    showToast('success', ar ? 'تم تسجيل الخروج من جميع الأجهزة المفتوحة بنجاح.' : 'Signed out from all active devices.');
                    navigate('home');
                  } else {
                    showToast('error', res.error || (ar ? 'تعذر تنفيذ الخروج من الأجهزة.' : 'Could not sign out from all devices.'));
                  }
                }}
                className="px-4 py-2.5 rounded-xl bg-rose-50 hover:bg-rose-100 border border-rose-200 text-rose-700 font-bold text-xs transition-all"
              >
                {ar ? 'تسجيل الخروج من جميع الأجهزة' : 'Sign Out from All Devices'}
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
                <h3 className="font-bold text-slate-900 text-sm">{ar ? 'تغيير البريد الإلكتروني للحساب' : 'Change Account Email'}</h3>
                <p className="text-[11px] text-slate-600">{ar ? 'البريد الإلكتروني الحالي:' : 'Current email:'} <span className="font-outfit text-slate-900 font-bold">{user.email}</span></p>
              </div>
            </div>

            <form onSubmit={handleChangeEmail} className="space-y-3 max-w-md text-xs font-cairo">
              <div>
                <label className="block text-slate-600 mb-1 font-bold">{ar ? 'البريد الإلكتروني الجديد:' : 'New Email Address:'}</label>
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
                {isChangingEmail ? (ar ? 'جاري التحديث...' : 'Updating...') : (ar ? 'تحديث البريد الإلكتروني' : 'Update Email')}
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
                <h3 className="font-bold text-slate-900 text-sm">{ar ? 'تغيير كلمة المرور' : 'Security & Password'}</h3>
                <p className="text-[11px] text-slate-600">{ar ? 'احرص على استخدام كلمة مرور قوية تحتوي على أحرف وأرقام لحماية حسابك.' : 'Use a strong password containing both letters and numbers.'}</p>
              </div>
            </div>

            <form onSubmit={handleChangePassword} className="space-y-4 max-w-md text-xs font-cairo">
              <div>
                <label className="block text-slate-600 mb-1 font-bold">{ar ? 'كلمة المرور الحالية:' : 'Current Password:'}</label>
                <input
                  type="password"
                  value={oldPassword}
                  onChange={(e) => setOldPassword(e.target.value)}
                  placeholder="••••••••"
                  className="w-full bg-slate-100 border border-slate-200 rounded-xl p-2.5 text-slate-900 font-outfit focus:outline-none focus:border-amber-400"
                />
              </div>

              <div>
                <label className="block text-slate-600 mb-1 font-bold">{ar ? 'كلمة المرور الجديدة:' : 'New Password:'}</label>
                <input
                  type="password"
                  required
                  value={newPassword}
                  onChange={(e) => setNewPassword(e.target.value)}
                  placeholder={ar ? '8 أحرف أو أكثر (حروف وأرقام)...' : '8+ chars (letters & digits)...'}
                  className="w-full bg-slate-100 border border-slate-200 rounded-xl p-2.5 text-slate-900 font-outfit focus:outline-none focus:border-amber-400"
                />
              </div>

              <div>
                <label className="block text-slate-600 mb-1 font-bold">{ar ? 'تأكيد كلمة المرور الجديدة:' : 'Confirm New Password:'}</label>
                <input
                  type="password"
                  required
                  value={confirmPassword}
                  onChange={(e) => setConfirmPassword(e.target.value)}
                  placeholder={ar ? 'أعد إدخال كلمة المرور الجديدة...' : 'Re-enter new password...'}
                  className="w-full bg-slate-100 border border-slate-200 rounded-xl p-2.5 text-slate-900 font-outfit focus:outline-none focus:border-amber-400"
                />
              </div>

              <div className="flex flex-wrap items-center gap-3 pt-1">
                <button
                  type="submit"
                  disabled={isChangingPass}
                  className="px-6 py-2.5 rounded-xl bg-amber-500 hover:bg-amber-400 text-black font-extrabold text-xs shadow-glow-gold transition-all"
                >
                  {isChangingPass ? (ar ? 'جاري التحديث...' : 'Updating...') : (ar ? 'تحديث كلمة المرور' : 'Update Password')}
                </button>
                <button
                  type="button"
                  onClick={async () => {
                    const res = await logoutAll();
                    if (res.success) {
                      showToast('success', ar ? 'تم تسجيل الخروج من جميع الأجهزة المفتوحة بنجاح.' : 'Signed out from all active devices.');
                      navigate('home');
                    } else {
                      showToast('error', res.error || (ar ? 'تعذر تنفيذ الخروج من الأجهزة.' : 'Could not sign out from all devices.'));
                    }
                  }}
                  className="px-4 py-2.5 rounded-xl bg-rose-50 hover:bg-rose-100 border border-rose-200 text-rose-700 font-bold text-xs transition-all"
                >
                  {ar ? 'تسجيل الخروج من جميع الأجهزة' : 'Sign Out from All Devices'}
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
              <h3 className="font-black text-rose-700 text-base">{ar ? 'منطقة الخطر: حذف الحساب نهائياً' : 'Danger Zone: Permanently Delete Account'}</h3>
              <p className="text-xs text-slate-600 mt-0.5">{ar ? 'حذف حسابك سيؤدي إلى مسح جميع بياناتك المحفوظة وعناوين التوصيل بشكل نهائي من قاعدة البيانات.' : 'Deleting your account permanently erases your saved profile data and shipping addresses from our database.'}</p>
            </div>
          </div>

          <div className="p-4 rounded-2xl bg-slate-100 border border-rose-500/20 text-xs text-slate-600 space-y-2">
            <p className="font-bold text-rose-700">{ar ? 'ماذا يحدث عند حذف حسابك؟' : 'What happens when you delete your account?'}</p>
            <ul className="list-disc list-inside space-y-1 text-[11px] text-slate-600">
              <li>{ar ? 'سيتم إزالة حسابك نهائياً من قاعدة بيانات Neon PostgreSQL.' : 'Your account will be permanently removed from Neon PostgreSQL.'}</li>
              <li>{ar ? 'سيتم مسح جميع عناوين الشحن المسجلة لك.' : 'All saved shipping addresses will be cleared.'}</li>
              <li>{ar ? 'لن تتمكن من استرجاع هذا الحساب مجدداً بنفس الصلاحيات.' : 'You will not be able to recover this account.'}</li>
            </ul>
          </div>

          <button
            onClick={() => setShowDeleteModal(true)}
            className="px-6 py-3 rounded-xl bg-rose-600 hover:bg-rose-600 text-on-brand font-extrabold text-xs flex items-center gap-2 shadow-lg shadow-rose-900/30 transition-all"
          >
            <Trash2 className="w-4 h-4" />
            <span>{ar ? 'طلب حذف الحساب وإخفاء الهوية نهائياً' : 'Request Account Deletion & Anonymization'}</span>
          </button>

          <div className="pt-4 border-t border-rose-500/20 space-y-3">
            <h4 className="font-bold text-slate-900 text-sm">{ar ? 'حقوق بياناتك (DSAR & إلغاء الاشتراك)' : 'Your Data Rights (DSAR & Unsubscribe)'}</h4>
            <p className="text-xs text-slate-600">
              {ar
                ? 'يمكنك تنزيل نسخة JSON من بياناتك المسجلة وطلباتك في أي وقت، أو إيقاف رسائل التسويق وتخصيص الذكاء الاصطناعي بضغطة واحدة.'
                : 'Download a JSON copy of your profile & orders anytime, or opt out of marketing and AI personalization in one click.'}
            </p>
            <div className="flex flex-wrap gap-2">
              <button
                type="button"
                onClick={async () => {
                  const res = await neonDb.exportMyData();
                  if (!res.success || !res.data) {
                    showToast('error', res.error || (ar ? 'تعذر تصدير بياناتك.' : 'Could not export your data.'));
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
                  showToast('success', ar ? 'تم تصدير نسخة بياناتك الكاملة بنجاح.' : 'Your complete data export has been downloaded.');
                }}
                className="px-4 py-2.5 rounded-xl bg-white border border-slate-300 hover:bg-slate-50 text-slate-900 font-bold text-xs"
              >
                {ar ? 'عرض وتصدير بياناتي (JSON / DSAR)' : 'Export My Data (JSON / DSAR)'}
              </button>
              <button
                type="button"
                onClick={async () => {
                  const res = await neonDb.updateConsentPreferences({ marketing_opt_in: false, ai_training_opt_in: false });
                  if (res.success) {
                    if (res.user) await updateProfile(res.user);
                    showToast('success', ar ? 'تم إلغاء الاشتراك من الرسائل التسويقية وتخصيص الذكاء الاصطناعي.' : 'Unsubscribed from marketing and AI personalization.');
                  } else {
                    showToast('error', res.error || (ar ? 'تعذر تحديث التفضيلات.' : 'Could not update preferences.'));
                  }
                }}
                className="px-4 py-2.5 rounded-xl bg-amber-50 border border-amber-300 hover:bg-amber-100 text-amber-900 font-bold text-xs"
              >
                {ar ? 'إلغاء الاشتراك التسويقي بضغطة واحدة' : 'Unsubscribe Marketing (One Click)'}
              </button>
            </div>
          </div>
        </div>
      )}

      {/* Delete Confirmation Modal */}
      {showDeleteModal && (
        <div className="fixed inset-0 z-50 bg-black/85 backdrop-blur-sm flex items-center justify-center p-4">
          <div role="dialog" aria-modal="true" aria-label={ar ? 'تأكيد نهائي لحذف الحساب' : 'Final Account Deletion Confirmation'} className="w-full max-w-md bg-white border border-rose-500/40 rounded-3xl p-6 text-slate-900 shadow-2xl space-y-4">
            <div className="flex items-center justify-between border-b border-slate-200 pb-3">
              <h3 className="font-bold text-sm text-rose-700 flex items-center gap-2">
                <AlertTriangle className="w-5 h-5" />
                <span>{ar ? 'تأكيد نهائي لحذف الحساب' : 'Final Confirmation to Delete Account'}</span></h3>
              <button onClick={() => setShowDeleteModal(false)} className="text-slate-600 hover:text-slate-900">✕</button>
            </div>

            <p className="text-xs text-slate-600 leading-relaxed">
              {ar ? (
                <>لتأكيد الحذف النهائي، يرجى كتابة كلمة <strong className="text-rose-700 font-bold">حذف</strong> في المربع التالي ثم اضغط على زر التأكيد:</>
              ) : (
                <>To permanently confirm deletion, type <strong className="text-rose-700 font-bold">DELETE</strong> below then press Confirm:</>
              )}
            </p>

            <input
              type="text"
              value={deleteConfirmText}
              onChange={(e) => setDeleteConfirmText(e.target.value)}
              placeholder={ar ? 'اكتب: حذف' : 'Type: DELETE'}
              className="w-full bg-slate-100 border border-rose-500/40 rounded-xl p-2.5 text-center text-slate-900 font-bold text-sm focus:outline-none focus:border-rose-400"
            />

            <div className="flex justify-end gap-2 pt-2">
              <button
                onClick={() => setShowDeleteModal(false)}
                className="px-4 py-2 rounded-xl bg-slate-100 text-slate-600 text-xs font-bold"
              >
                {ar ? 'إلغاء التراجع' : 'Cancel'}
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
                {isDeleting ? (ar ? 'جاري الحذف...' : 'Deleting...') : (ar ? 'تأكيد الحذف نهائياً' : 'Permanently Delete')}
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
