import React, { useState, useEffect, useRef } from 'react';
import {
  X,
  Lock,
  Mail,
  User as UserIcon,
  Phone,
  CheckCircle,
  ShieldCheck,
  ArrowRight,
  ArrowLeft,
  KeyRound,
  RotateCcw,
  Sparkles,
  AlertCircle
} from 'lucide-react';
import confetti from 'canvas-confetti';
import { useAuth } from '../context/AuthContext';
import { useLanguage } from '../context/LanguageContext';
import { useStore } from '../context/StoreContext';
import { loadGoogleIdentity } from '../services/googleIdentity';
import { JoeStoreLogo } from './JoeStoreLogo';

declare global {
  interface Window {
    google?: any;
  }
}

export const AuthModal: React.FC = () => {
  const {
    isAuthModalOpen,
    closeAuthModal,
    authMessage,
    loginWithGoogle,
    loginWithEmail,
    pendingSecondFactor,
    completeSecondFactor,
    sendOtp,
    verifyOtpAndRegister,
    requestPasswordReset,
    completePasswordReset,
    openAuthModal,
    redirectAfterLogin
  } = useAuth();

  const { navigate } = useStore();
  const { t, isRTL, language } = useLanguage();
  const ar = language === 'ar';

  // Mode: 'login' | 'register' | 'otp_verify' | 'forgot' | 'reset'
  const [mode, setMode] = useState<'login' | 'register' | 'otp_verify' | 'forgot' | 'reset'>('login');
  const [resetToken, setResetToken] = useState('');
  const [resetNewPassword, setResetNewPassword] = useState('');

  // Registration & Login inputs
  const [name, setName] = useState('');
  const [email, setEmail] = useState('');
  const [password, setPassword] = useState('');
  const [phone, setPhone] = useState('');

  // OTP inputs
  const [otpCode, setOtpCode] = useState(['', '', '', '', '', '']);
  const otpInputsRef = useRef<(HTMLInputElement | null)[]>([]);
  const [resendCooldown, setResendCooldown] = useState(0);

  // Staff 2FA (TOTP) — only appears after the server rejects a login with TOTP_REQUIRED/TOTP_INVALID.
  const [totpCode, setTotpCode] = useState('');
  const [totpRequired, setTotpRequired] = useState(false);

  const [errorMsg, setErrorMsg] = useState('');
  const [successMsg, setSuccessMsg] = useState('');
  const [loading, setLoading] = useState(false);
  const [parentalConfirmed, setParentalConfirmed] = useState(false);
  const [marketingOptIn, setMarketingOptIn] = useState(false);
  const [aiTrainingOptIn, setAiTrainingOptIn] = useState(false);
  const [googleStatus, setGoogleStatus] = useState<'loading' | 'ready' | 'error'>('loading');
  const [googleError, setGoogleError] = useState('');
  const [googleRetry, setGoogleRetry] = useState(0);

  // Google Sign-In Client ID
  const googleClientId =
    (typeof import.meta !== 'undefined' && import.meta.env?.VITE_GOOGLE_CLIENT_ID) ||
    '294509556603-op9cbf1s15b9nk1hgpnb8sfugfvqeer8.apps.googleusercontent.com';

  const googleBtnContainerRef = useRef<HTMLDivElement>(null);

  useEffect(() => {
    if (typeof window === 'undefined') return;
    const sp = new URLSearchParams(window.location.search);
    const tok = sp.get('resetToken');
    const em = sp.get('email');
    if (tok && /^[a-f0-9]{64}$/.test(tok)) {
      setResetToken(tok);
      if (em) setEmail(em);
      setMode('reset');
      openAuthModal(ar ? 'أدخل كلمة المرور الجديدة لإكمال إعادة التعيين.' : 'Enter your new password to complete reset.');
    }
  }, []);

  useEffect(() => {
    if (!isAuthModalOpen) return;
    const handleKeyDown = (e: KeyboardEvent) => {
      if (e.key === 'Escape') {
        closeAuthModal();
      }
    };
    window.addEventListener('keydown', handleKeyDown);
    return () => window.removeEventListener('keydown', handleKeyDown);
  }, [isAuthModalOpen, closeAuthModal]);

  // Render the official sign-in button when Identity Services is ready.
  useEffect(() => {
    if (!isAuthModalOpen || mode === 'otp_verify' || mode === 'forgot' || mode === 'reset') return;
    let cancelled = false;
    setGoogleStatus('loading');
    setGoogleError('');
    loadGoogleIdentity().then(google => {
      if (cancelled || !googleBtnContainerRef.current) return;
      google.initialize({
        client_id: googleClientId,
        callback: handleGoogleCredentialResponse,
        auto_select: false,
        cancel_on_tap_outside: true,
      });
      google.renderButton(googleBtnContainerRef.current, {
        theme: 'outline',
        size: 'large',
        width: 320,
        text: 'continue_with',
        shape: 'pill',
        locale: isRTL ? 'ar' : 'en'
      });
      setGoogleStatus('ready');
    }).catch(error => {
      if (cancelled) return;
      setGoogleStatus('error');
      setGoogleError(error.message || (ar ? 'تعذّر تجهيز تسجيل Google. أعد المحاولة.' : 'Unable to load Google Sign-In. Please retry.'));
    });
    return () => { cancelled = true; };
  }, [isAuthModalOpen, mode, googleRetry, googleClientId, isRTL, ar]);

  // Cooldown countdown timer for OTP resend
  useEffect(() => {
    if (resendCooldown <= 0) return;
    const interval = setInterval(() => {
      setResendCooldown(prev => prev - 1);
    }, 1000);
    return () => clearInterval(interval);
  }, [resendCooldown]);

  if (!isAuthModalOpen) return null;

  // Send the signed credential to the server for verification.
  const handleGoogleCredentialResponse = async (response: any) => {
    if (!response || !response.credential) return;
    setLoading(true);
    setErrorMsg('');

    try {
      await loginWithGoogle({ credential: response.credential });

      confetti({
        particleCount: 50,
        spread: 60,
        origin: { y: 0.6 }
      });

      if (redirectAfterLogin) navigate(redirectAfterLogin as any);
    } catch (err: any) {
      setErrorMsg(err.message || (ar ? 'تعذر تسجيل الدخول بحساب Google. يرجى المحاولة مرة أخرى.' : 'Unable to sign in with Google. Please try again.'));
    } finally {
      setLoading(false);
    }
  };

  // Submit Handler for Login or Register
  const handleSubmit = async (e: React.FormEvent) => {
    e.preventDefault();
    setErrorMsg('');
    if (mode === 'register' && !parentalConfirmed) {
      setErrorMsg(ar ? 'يرجى الإقرار بأن عمرك 18 عاماً فأكثر أو الحصول على موافقة ولي الأمر لإنشاء الحساب.' : 'Please confirm you are 18+ or have legal guardian consent to create an account.');
      return;
    }
    setLoading(true);

    try {
      if (mode === 'login') {
        const ok = await loginWithEmail(email, password, totpRequired ? totpCode : undefined);
        if (ok) {
          if (redirectAfterLogin) navigate(redirectAfterLogin as any);
        }
      } else if (mode === 'register') {
        if (!name.trim() || !phone.trim() || !email.trim() || !password) {
          setErrorMsg(ar ? 'يرجى ملء جميع الحقول المطلوبة.' : 'Please fill in all required fields.');
          setLoading(false);
          return;
        }

        // Send 6-digit Verification Code via Resend
        const otpRes: any = await sendOtp(email.trim(), name.trim());
        if (otpRes.success) {
          setMode('otp_verify');
          setResendCooldown(60);
          setSuccessMsg(otpRes.message || (ar ? `تم إرسال كود التأكيد إلى بريدك الإلكتروني: ${email}` : `Verification code sent to your email: ${email}`));
        } else {
          setErrorMsg(otpRes.error || (ar ? 'تعذر إرسال كود التأكيد، يرجى مراجعة البريد الإلكتروني.' : 'Unable to send verification code. Please check your email address.'));
        }
      }
    } catch (err: any) {
      if (err.code === 'TOTP_REQUIRED' || err.code === 'TOTP_INVALID') {
        setTotpRequired(true);
        setErrorMsg(err.message || (ar ? 'أدخل كود المصادقة الثنائية.' : 'Enter your two-factor authentication code.'));
      } else {
        setErrorMsg(err.message || (ar ? 'حدث خطأ أثناء المعالجة.' : 'An error occurred while processing your request.'));
      }
    } finally {
      setLoading(false);
    }
  };

  // Handle OTP Digit Input
  const handleOtpChange = (index: number, value: string) => {
    if (value.length > 1) {
      value = value.slice(-1);
    }

    const newCode = [...otpCode];
    newCode[index] = value;
    setOtpCode(newCode);

    // Auto-advance to next input
    if (value && index < 5) {
      otpInputsRef.current[index + 1]?.focus();
    }
  };

  const handleOtpKeyDown = (index: number, e: React.KeyboardEvent<HTMLInputElement>) => {
    if (e.key === 'Backspace' && !otpCode[index] && index > 0) {
      otpInputsRef.current[index - 1]?.focus();
    }
  };

  // Handle OTP Paste (e.g. user copies 6-digit code)
  const handleOtpPaste = (e: React.ClipboardEvent<HTMLInputElement>) => {
    e.preventDefault();
    const pasted = e.clipboardData.getData('text').trim().slice(0, 6);
    if (/^\d+$/.test(pasted)) {
      const digits = pasted.split('');
      const newCode = [...otpCode];
      digits.forEach((d, i) => {
        if (i < 6) newCode[i] = d;
      });
      setOtpCode(newCode);
      const nextIdx = Math.min(digits.length, 5);
      otpInputsRef.current[nextIdx]?.focus();
    }
  };

  // Submit OTP Verification
  const handleVerifyOtp = async (e: React.FormEvent) => {
    e.preventDefault();
    const fullCode = otpCode.join('');
    if (fullCode.length < 6) {
      setErrorMsg(ar ? 'يرجى إدخال كود التأكيد كاملاً (6 أرقام).' : 'Please enter the full 6-digit verification code.');
      return;
    }

    setLoading(true);
    setErrorMsg('');

    try {
      const res = await verifyOtpAndRegister({
        email: email.trim(),
        code: fullCode,
        name: name.trim(),
        phone: phone.trim(),
        password: password,
        marketing_opt_in: marketingOptIn,
        ai_training_opt_in: aiTrainingOptIn,
        parental_consent: parentalConfirmed
      });

      if (res.success) {
        confetti({
          particleCount: 80,
          spread: 80,
          origin: { y: 0.6 }
        });

        if (redirectAfterLogin) {
          navigate(redirectAfterLogin as any);
        }
      } else {
        setErrorMsg(res.error || (ar ? 'كود التأكيد غير صحيح.' : 'Invalid verification code.'));
      }
    } catch (err: any) {
      setErrorMsg(err.message || (ar ? 'حدث خطأ أثناء التحقق من الكود.' : 'An error occurred while verifying the code.'));
    } finally {
      setLoading(false);
    }
  };

  // Resend OTP Code
  const handleResendOtp = async () => {
    if (resendCooldown > 0 || loading) return;
    setLoading(true);
    setErrorMsg('');

    try {
      const res: any = await sendOtp(email.trim(), name.trim());
      if (res.success) {
        setResendCooldown(60);
        setSuccessMsg(res.message || (ar ? 'تمت إعادة إرسال كود التأكيد إلى بريدك الإلكتروني بنجاح!' : 'Verification code resent to your email successfully!'));
      } else {
        setErrorMsg(res.error || (ar ? 'تعذر إعادة إرسال الكود.' : 'Unable to resend code.'));
      }
    } catch (err: any) {
      setErrorMsg(err.message || (ar ? 'حدث خطأ أثناء إعادة إرسال الكود.' : 'An error occurred while resending the code.'));
    } finally {
      setLoading(false);
    }
  };

  if(pendingSecondFactor) return <div className="fixed inset-0 z-50 bg-black/70 flex items-center justify-center p-4"><form className="bg-white text-slate-900 rounded-3xl p-7 space-y-5 w-full max-w-md" onSubmit={async e=>{e.preventDefault();setLoading(true);setErrorMsg('');try{await completeSecondFactor(totpCode);if(redirectAfterLogin)navigate(redirectAfterLogin as any)}catch(err:any){setErrorMsg(err.message||(ar?'تعذر التحقق.':'Verification failed.'))}finally{setLoading(false)}}}><h2 className="text-xl font-black">{ar?'كود المصادقة الثنائية':'Two-Factor Authentication Code'}</h2><p className="text-sm text-slate-600">{ar?'أدخل كود تطبيق المصادقة لإكمال تسجيل الدخول.':'Enter the code from your authenticator app to complete sign-in.'}</p><input aria-label={ar?'كود المصادقة الثنائية':'Two-Factor Authentication Code'} className="w-full border rounded-xl p-3 text-center text-xl tracking-widest" inputMode="numeric" autoComplete="one-time-code" autoFocus maxLength={6} value={totpCode} onChange={e=>setTotpCode(e.target.value.replace(/\D/g,'').slice(0,6))}/>{errorMsg&&<p role="alert" className="text-rose-700 text-sm">{errorMsg}</p>}<button disabled={loading||totpCode.length!==6} className="w-full bg-amber-500 font-bold rounded-xl p-3 disabled:opacity-50">{loading?(ar?'جارٍ التحقق…':'Verifying...'):(ar?'تأكيد الدخول':'Verify & Sign In')}</button><button type="button" onClick={closeAuthModal} className="w-full text-sm text-slate-600">{ar?'إغلاق':'Close'}</button></form></div>;
  return (
    <div
      className="fixed inset-0 z-50 overflow-y-auto bg-black/85 backdrop-blur-md flex items-center justify-center p-4"
      role="dialog"
      aria-modal="true"
      aria-label={ar ? 'بوابة تسجيل الدخول' : 'Account Sign In Portal'}
    >
      <div
        onClick={(e) => e.stopPropagation()}
        className="relative w-full max-w-md bg-white border border-amber-500/40 rounded-3xl shadow-2xl p-6 sm:p-8 text-slate-900 font-cairo space-y-5 animate-in fade-in zoom-in-95 duration-200"
      >
        {/* Close Button */}
        <button
          onClick={closeAuthModal}
          className={`absolute top-5 ${isRTL ? 'left-5' : 'right-5'} p-1.5 rounded-xl bg-slate-100 hover:bg-slate-200 text-slate-600 hover:text-slate-900 transition-colors`}
          title={ar ? 'إغلاق' : 'Close'}
        >
          <X className="w-5 h-5" />
        </button>

        {/* ============================================================== */}
        {/* SCREEN 1 & 2: LOGIN OR REGISTRATION FORM                      */}
        {/* ============================================================== */}
        {mode === 'forgot' ? (
          <form
            onSubmit={async (e) => {
              e.preventDefault();
              setErrorMsg(''); setSuccessMsg(''); setLoading(true);
              try {
                const res = await requestPasswordReset(email.trim());
                if (res.success) setSuccessMsg(res.message || (ar ? 'تم إرسال رابط استعادة كلمة المرور (صالح لمدة 30 دقيقة).' : 'Password reset link sent (valid for 30 minutes).'));
                else setErrorMsg(res.error || (ar ? 'تعذر إرسال رابط الاستعادة.' : 'Unable to send reset link.'));
              } catch (err: any) {
                setErrorMsg(err?.message || (ar ? 'تعذر إرسال رابط الاستعادة.' : 'Unable to send reset link.'));
              } finally { setLoading(false); }
            }}
            className="space-y-4 pt-2"
          >
            <h2 className="text-lg font-black text-slate-900 text-center">{ar ? 'استعادة كلمة المرور' : 'Reset Password'}</h2>
            <p className="text-xs text-slate-600 text-center">{ar ? 'أدخل بريدك المسجل وسنرسل لك رابطاً آمناً ينتهي خلال 30 دقيقة.' : 'Enter your registered email and we will send you a secure reset link expiring in 30 minutes.'}</p>
            <input
              type="email"
              required
              value={email}
              onChange={(e) => setEmail(e.target.value)}
              placeholder="name@gmail.com"
              className="w-full bg-slate-100 border border-slate-200 rounded-xl px-4 py-2.5 text-slate-900 font-outfit text-xs"
            />
            {successMsg && <p className="text-xs text-emerald-700 bg-emerald-50 border border-emerald-200 rounded-xl p-2.5">{successMsg}</p>}
            {errorMsg && <p role="alert" className="text-xs text-rose-700 bg-rose-50 border border-rose-200 rounded-xl p-2.5">{errorMsg}</p>}
            <button type="submit" disabled={loading} className="w-full py-2.5 rounded-xl bg-amber-500 hover:bg-amber-400 text-black font-black text-xs">
              {loading ? (ar ? 'جاري الإرسال...' : 'Sending...') : (ar ? 'إرسال رابط إعادة التعيين' : 'Send Reset Link')}
            </button>
            <button type="button" onClick={() => { setMode('login'); setErrorMsg(''); setSuccessMsg(''); }} className="w-full text-xs text-slate-600 hover:underline">
              {ar ? 'العودة لتسجيل الدخول' : 'Back to Sign In'}
            </button>
          </form>
        ) : mode === 'reset' ? (
          <form
            onSubmit={async (e) => {
              e.preventDefault();
              setErrorMsg(''); setSuccessMsg(''); setLoading(true);
              try {
                const res = await completePasswordReset(resetToken, resetNewPassword);
                if (res.success) {
                  setSuccessMsg(res.message || (ar ? 'تم تحديث كلمة المرور بنجاح.' : 'Password updated successfully.'));
                  setResetToken(''); setResetNewPassword('');
                  window.history.replaceState({}, '', '/');
                  setTimeout(() => setMode('login'), 1200);
                } else {
                  setErrorMsg(res.error || (ar ? 'تعذر إعادة تعيين كلمة المرور.' : 'Unable to reset password.'));
                }
              } catch (err: any) {
                setErrorMsg(err?.message || (ar ? 'تعذر إعادة تعيين كلمة المرور.' : 'Unable to reset password.'));
              } finally { setLoading(false); }
            }}
            className="space-y-4 pt-2"
          >
            <h2 className="text-lg font-black text-slate-900 text-center">{ar ? 'تعيين كلمة مرور جديدة' : 'Set New Password'}</h2>
            <input
              type="password"
              required
              value={resetNewPassword}
              onChange={(e) => setResetNewPassword(e.target.value)}
              placeholder={ar ? '8 أحرف على الأقل (حروف وأرقام)' : 'At least 8 characters (letters & numbers)'}
              className="w-full bg-slate-100 border border-slate-200 rounded-xl px-4 py-2.5 text-slate-900 font-outfit text-xs"
            />
            {successMsg && <p className="text-xs text-emerald-700 bg-emerald-50 border border-emerald-200 rounded-xl p-2.5">{successMsg}</p>}
            {errorMsg && <p role="alert" className="text-xs text-rose-700 bg-rose-50 border border-rose-200 rounded-xl p-2.5">{errorMsg}</p>}
            <button type="submit" disabled={loading} className="w-full py-2.5 rounded-xl bg-amber-500 hover:bg-amber-400 text-black font-black text-xs">
              {loading ? (ar ? 'جاري الحفظ...' : 'Saving...') : (ar ? 'حفظ كلمة المرور الجديدة' : 'Save New Password')}
            </button>
          </form>
        ) : mode !== 'otp_verify' ? (
          <>
            {/* Header */}
            <div className="text-center space-y-2.5">
              <div className="flex justify-center">
                <JoeStoreLogo size="md" showSubtitle={false} />
              </div>
              <h2 className="text-xl font-black text-slate-900">
                {mode === 'login' ? (ar ? 'تسجيل الدخول إلى JOE Store' : 'Sign In to JOE Store') : (ar ? 'إنشاء حساب جديد وتوثيقه' : 'Create & Verify New Account')}
              </h2>
              <p className="text-xs text-slate-600">
                {mode === 'login'
                  ? (ar ? 'مرحباً بعودتك! سجل دخولك لمتابعة طلباتك وشهادات الضمان.' : 'Welcome back! Sign in to track your orders and warranties.')
                  : (ar ? 'أنشئ حسابك واستمتع بتجربة تسوق حصرية وضمان معتمد.' : 'Create your account to enjoy genuine tech shopping and verified warranty coverage.')}
              </p>
              {authMessage && (
                <div className="p-2.5 rounded-xl bg-amber-500/15 border border-amber-500/30 text-amber-700 text-xs font-semibold leading-relaxed">
                  {authMessage}
                </div>
              )}
            </div>

            {/* 1. Google One-Click Button */}
            <div className="space-y-2">
              <div className="relative flex justify-center w-full min-h-[44px]">
                <div ref={googleBtnContainerRef} className={`flex justify-center w-full min-h-[44px] ${loading ? 'opacity-65' : ''}`} />
              </div>
              {googleStatus === 'loading' && <p role="status" className="text-center text-xs text-slate-600">{ar ? 'جاري تجهيز تسجيل الدخول باستخدام Google…' : 'Loading Google Sign-In…'}</p>}
              {googleStatus === 'error' && (
                <div className="text-center space-y-2">
                  <p role="alert" className="text-xs text-rose-700">{googleError}</p>
                  <button type="button" onClick={() => setGoogleRetry(value => value + 1)} className="text-xs font-bold text-amber-700 underline">{ar ? 'إعادة تحميل تسجيل Google' : 'Reload Google Sign-In'}</button>
                </div>
              )}
            </div>

            {/* Divider */}
            <div className="relative flex items-center justify-center">
              <div className="border-t border-slate-200 w-full" />
              <span className="bg-white px-3 text-[11px] text-slate-500 uppercase tracking-wider font-semibold">
                {ar ? 'أو بالبريد الإلكتروني' : 'Or with Email'}
              </span>
            </div>

            {/* Form */}
            <form onSubmit={handleSubmit} className="space-y-3.5 text-xs">
              {mode === 'register' && (
                <>
                  <div>
                    <label className="block text-slate-600 font-semibold mb-1">{ar ? 'الاسم الكامل *' : 'Full Name *'}</label>
                    <div className="relative">
                      <input
                        type="text"
                        required
                        value={name}
                        onChange={(e) => setName(e.target.value)}
                        placeholder={ar ? 'مثال: أحمد عبد الرحمن' : 'e.g. Ahmed Mohamed'}
                        className={`w-full bg-slate-100 border border-slate-200 rounded-xl ${isRTL ? 'pr-4 pl-10' : 'pl-4 pr-10'} py-2.5 text-slate-900 placeholder-slate-500 focus:outline-none focus:border-amber-400`}
                      />
                      <UserIcon className={`w-4 h-4 text-slate-500 absolute ${isRTL ? 'left-3' : 'right-3'} top-3`} />
                    </div>
                  </div>

                  <div>
                    <label className="block text-slate-600 font-semibold mb-1">{ar ? 'رقم الهاتف (الواتساب) *' : 'Phone / WhatsApp Number *'}</label>
                    <div className="relative">
                      <input
                        type="tel"
                        required
                        value={phone}
                        onChange={(e) => setPhone(e.target.value)}
                        placeholder="010XXXXXXXX"
                        className={`w-full bg-slate-100 border border-slate-200 rounded-xl ${isRTL ? 'pr-4 pl-10' : 'pl-4 pr-10'} py-2.5 text-slate-900 font-outfit placeholder-slate-500 focus:outline-none focus:border-amber-400`}
                      />
                      <Phone className={`w-4 h-4 text-slate-500 absolute ${isRTL ? 'left-3' : 'right-3'} top-3`} />
                    </div>
                  </div>
                </>
              )}

              <div>
                <label className="block text-slate-600 font-semibold mb-1">
                  {ar ? 'البريد الإلكتروني (Gmail / Email) *' : 'Email Address *'}
                </label>
                <div className="relative">
                  <input
                    type="email"
                    required
                    value={email}
                    onChange={(e) => setEmail(e.target.value)}
                    placeholder="name@gmail.com"
                    className={`w-full bg-slate-100 border border-slate-200 rounded-xl ${isRTL ? 'pr-4 pl-10' : 'pl-4 pr-10'} py-2.5 text-slate-900 font-outfit placeholder-slate-500 focus:outline-none focus:border-amber-400`}
                  />
                  <Mail className={`w-4 h-4 text-slate-500 absolute ${isRTL ? 'left-3' : 'right-3'} top-3`} />
                </div>
                {mode === 'register' && (
                  <p className="text-[10px] text-amber-700/80 mt-1 flex items-center gap-1">
                    <ShieldCheck className="w-3.5 h-3.5 text-amber-700" />
                    <span>{ar ? 'سيتم إرسال كود تأكيد مكون من 6 أرقام إلى هذا البريد.' : 'A 6-digit verification code will be sent to this email.'}</span>
                  </p>
                )}
              </div>

              <div>
                <label className="block text-slate-600 font-semibold mb-1">{ar ? 'كلمة المرور *' : 'Password *'}</label>
                <div className="relative">
                  <input
                    type="password"
                    required
                    value={password}
                    onChange={(e) => setPassword(e.target.value)}
                    placeholder="••••••••"
                    className={`w-full bg-slate-100 border border-slate-200 rounded-xl ${isRTL ? 'pr-4 pl-10' : 'pl-4 pr-10'} py-2.5 text-slate-900 font-outfit placeholder-slate-500 focus:outline-none focus:border-amber-400`}
                  />
                  <Lock className={`w-4 h-4 text-slate-500 absolute ${isRTL ? 'left-3' : 'right-3'} top-3`} />
                </div>
                {mode === 'login' && (
                  <div className={`mt-1.5 ${isRTL ? 'text-left' : 'text-right'}`}>
                    <button
                      type="button"
                      onClick={() => { setMode('forgot'); setErrorMsg(''); setSuccessMsg(''); }}
                      className="text-[11px] font-bold text-amber-700 hover:underline"
                    >
                      {ar ? 'نسيت كلمة المرور؟' : 'Forgot password?'}
                    </button>
                  </div>
                )}
              </div>

              {mode === 'login' && totpRequired && (
                <div>
                  <label className="block text-slate-600 font-semibold mb-1">{ar ? 'كود المصادقة الثنائية (2FA)' : 'Two-Factor Code (2FA)'}</label>
                  <input
                    type="text"
                    inputMode="numeric"
                    autoFocus
                    maxLength={6}
                    value={totpCode}
                    onChange={(e) => setTotpCode(e.target.value.replace(/\D/g, '').slice(0, 6))}
                    placeholder="123456"
                    className="w-full bg-slate-100 border border-slate-200 rounded-xl px-4 py-2.5 text-center tracking-[0.3em] text-slate-900 font-outfit placeholder-slate-500 focus:outline-none focus:border-amber-400"
                  />
                </div>
              )}

              {mode === 'register' && (
                <div className="space-y-2 p-3 rounded-xl bg-slate-50 border border-slate-200 text-[11px] text-slate-700">
                  <label className="flex items-start gap-2 cursor-pointer font-semibold text-slate-900">
                    <input
                      type="checkbox"
                      checked={parentalConfirmed}
                      onChange={e => {
                        setParentalConfirmed(e.target.checked);
                        if (e.target.checked && (errorMsg.includes('18') || errorMsg.includes('guardian'))) setErrorMsg('');
                      }}
                      className="mt-0.5 w-4 h-4 accent-amber-600 shrink-0"
                    />
                    <span>{ar ? 'أقر أن عمري 18 عاماً فأكثر أو لدي موافقة ولي الأمر القانونية لاستخدام المتجر *' : 'I confirm that I am 18 years or older, or have legal guardian consent to use the store *'}</span>
                  </label>
                  <label className="flex items-start gap-2 cursor-pointer">
                    <input
                      type="checkbox"
                      checked={marketingOptIn}
                      onChange={e => setMarketingOptIn(e.target.checked)}
                      className="mt-0.5 w-4 h-4 accent-amber-600 shrink-0"
                    />
                    <span>{ar ? '(اختياري) أوافق على استلام العروض والتخفيضات عبر واتساب والبريد — يمكنك الإلغاء بضغطة واحدة.' : '(Optional) I agree to receive offers and discounts via WhatsApp & Email — opt out anytime in one click.'}</span>
                  </label>
                  <label className="flex items-start gap-2 cursor-pointer">
                    <input
                      type="checkbox"
                      checked={aiTrainingOptIn}
                      onChange={e => setAiTrainingOptIn(e.target.checked)}
                      className="mt-0.5 w-4 h-4 accent-amber-600 shrink-0"
                    />
                    <span>{ar ? '(اختياري) أوافق على استخدام تفضيلاتي لتحسين توصيات المنتجات بالذكاء الاصطناعي.' : '(Optional) I consent to using my preferences for AI-powered product recommendations.'}</span>
                  </label>
                </div>
              )}

              {errorMsg && (
                <p className="text-xs text-rose-700 font-semibold bg-rose-500/10 p-2.5 rounded-xl border border-rose-500/20">
                  {errorMsg}
                </p>
              )}

              <button
                type="submit"
                disabled={loading}
                className="w-full py-3 rounded-xl bg-gradient-to-r from-amber-500 to-amber-600 hover:from-amber-400 hover:to-amber-500 text-black font-black text-xs sm:text-sm shadow-glow-gold transition-all active:scale-95 disabled:opacity-50 flex items-center justify-center gap-2"
              >
                {loading ? (
                  <span>{ar ? 'جاري المعالجة...' : 'Processing...'}</span>
                ) : mode === 'login' ? (
                  <span>{t('signIn')}</span>
                ) : (
                  <span>{ar ? 'متابعة وإرسال كود التأكيد' : 'Continue & Send Verification Code'}</span>
                )}
              </button>

              <p
                data-testid="auth-policy-notice"
                className="text-[11px] text-slate-500 text-center leading-relaxed pt-1"
              >
                {ar
                  ? (mode === 'login'
                      ? 'بمجرد الضغط على زر «تسجيل الدخول» أو المتابعة بحساب Google، فإنك توافق على '
                      : 'بمتابعة إنشاء الحساب، فإنك توافق على ')
                  : (mode === 'login'
                      ? 'By clicking Sign In or continuing with Google, you agree to our '
                      : 'By continuing registration, you agree to our ')}
                <button
                  type="button"
                  onClick={() => { closeAuthModal(); navigate('terms'); }}
                  className="text-amber-700 font-bold hover:underline"
                >
                  {ar ? 'شروط الاستخدام' : 'Terms of Service'}
                </button>
                {ar ? '، ' : ', '}
                <button
                  type="button"
                  onClick={() => { closeAuthModal(); navigate('privacy'); }}
                  className="text-amber-700 font-bold hover:underline"
                >
                  {ar ? 'سياسة الخصوصية' : 'Privacy Policy'}
                </button>
                {ar ? '، و' : ', & '}
                <button
                  type="button"
                  onClick={() => { closeAuthModal(); navigate('refund'); }}
                  className="text-amber-700 font-bold hover:underline"
                >
                  {ar ? 'الاستبدال والضمان والشحن' : 'Warranty, Returns & Shipping'}
                </button>
                .
              </p>
            </form>

            {/* Toggle Mode */}
            <div className="text-center pt-2 text-xs text-slate-600">
              {mode === 'login' ? (
                <span>
                  {ar ? 'ليس لديك حساب بعد؟ ' : "Don't have an account? "}
                  <button
                    type="button"
                    onClick={() => {
                      setMode('register');
                      setErrorMsg('');
                    }}
                    className="text-amber-700 font-bold hover:underline"
                  >
                    {t('signUp')}
                  </button>
                </span>
              ) : (
                <span>
                  {ar ? 'لديك حساب بالفعل؟ ' : 'Already have an account? '}
                  <button
                    type="button"
                    onClick={() => {
                      setMode('login');
                      setErrorMsg('');
                    }}
                    className="text-amber-700 font-bold hover:underline"
                  >
                    {t('signIn')}
                  </button>
                </span>
              )}
            </div>
          </>
        ) : (
          /* ============================================================== */
          /* SCREEN 3: 6-DIGIT EMAIL OTP VERIFICATION SCREEN                */
          /* ============================================================== */
          <div className="space-y-5 animate-in fade-in duration-300">
            {/* Header */}
            <div className="text-center space-y-2">
              <div className="w-14 h-14 rounded-2xl bg-amber-500/20 text-amber-700 border border-amber-500/40 flex items-center justify-center mx-auto shadow-inner">
                <KeyRound className="w-7 h-7" />
              </div>
              <h2 className="text-xl font-black text-slate-900">
                {ar ? 'تأكيد بريدك الإلكتروني' : 'Verify Your Email'}
              </h2>
              <p className="text-xs text-slate-600 leading-relaxed">
                {ar ? 'أرسلنا كود تحقق مكون من 6 أرقام إلى:' : 'We sent a 6-digit verification code to:'}
              </p>
              <div className="inline-flex items-center gap-2 px-3 py-1 rounded-full bg-slate-100 border border-amber-500/30 text-amber-700 text-xs font-mono font-bold">
                <Mail className="w-3.5 h-3.5" />
                <span>{email}</span>
                <button
                  type="button"
                  onClick={() => setMode('register')}
                  className="text-[10px] text-slate-600 hover:text-slate-900 underline mx-1"
                >
                  {ar ? 'تعديل' : 'Edit'}
                </button>
              </div>
            </div>

            {/* Status Feedback */}
            {successMsg && (
              <div className="p-3 rounded-2xl bg-emerald-500/15 border border-emerald-500/30 text-emerald-700 text-xs flex items-center gap-2">
                <CheckCircle className="w-4 h-4 text-emerald-700 flex-shrink-0" />
                <span>{successMsg}</span>
              </div>
            )}

            {errorMsg && (
              <div className="p-3 rounded-2xl bg-red-500/15 border border-red-500/30 text-red-700 text-xs flex items-center gap-2">
                <AlertCircle className="w-4 h-4 text-red-700 flex-shrink-0" />
                <span>{errorMsg}</span>
              </div>
            )}

            {/* 6 Digits Boxes */}
            <form onSubmit={handleVerifyOtp} className="space-y-5">
              <div className="flex items-center justify-center gap-2 sm:gap-3 dir-ltr" dir="ltr">
                {otpCode.map((digit, idx) => (
                  <input
                    key={idx}
                    ref={(el) => (otpInputsRef.current[idx] = el)}
                    type="text"
                    inputMode="numeric"
                    maxLength={1}
                    value={digit}
                    onChange={(e) => handleOtpChange(idx, e.target.value)}
                    onKeyDown={(e) => handleOtpKeyDown(idx, e)}
                    onPaste={handleOtpPaste}
                    className="w-11 h-13 sm:w-12 sm:h-14 text-center text-xl sm:text-2xl font-black font-outfit text-amber-700 bg-slate-100 border-2 border-slate-200 rounded-2xl focus:border-amber-400 focus:bg-slate-100 focus:outline-none transition-all shadow-inner"
                  />
                ))}
              </div>


              {/* Submit Verification */}
              <button
                type="submit"
                disabled={loading || otpCode.join('').length < 6}
                className="w-full py-3.5 rounded-xl bg-gradient-to-r from-amber-500 to-amber-600 hover:from-amber-400 hover:to-amber-500 text-black font-black text-xs sm:text-sm shadow-glow-gold transition-all active:scale-95 disabled:opacity-40 flex items-center justify-center gap-2"
              >
                {loading ? (ar ? 'جاري التحقق...' : 'Verifying...') : (ar ? 'تأكيد وتفعيل الحساب' : 'Verify & Activate Account')}
              </button>

              {/* Resend Cooldown */}
              <div className="flex items-center justify-between text-xs text-slate-600 pt-2 border-t border-slate-200">
                <button
                  type="button"
                  onClick={() => setMode('register')}
                  className="hover:text-slate-900 flex items-center gap-1"
                >
                  {isRTL ? <ArrowRight className="w-3.5 h-3.5" /> : <ArrowLeft className="w-3.5 h-3.5" />}
                  <span>{ar ? 'العودة للخلف' : 'Back'}</span>
                </button>

                <button
                  type="button"
                  disabled={resendCooldown > 0 || loading}
                  onClick={handleResendOtp}
                  className={`flex items-center gap-1.5 font-bold ${
                    resendCooldown > 0 ? 'text-slate-500 cursor-not-allowed' : 'text-amber-700 hover:underline'
                  }`}
                >
                  <RotateCcw className="w-3.5 h-3.5" />
                  <span>
                    {resendCooldown > 0
                      ? (ar ? `إعادة الإرسال بعد (${resendCooldown} ث)` : `Resend in (${resendCooldown}s)`)
                      : (ar ? 'إعادة إرسال الكود' : 'Resend Code')}
                  </span>
                </button>
              </div>
            </form>
          </div>
        )}
      </div>
    </div>
  );
};
