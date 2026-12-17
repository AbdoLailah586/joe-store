import React from 'react';
import { ShieldCheck } from 'lucide-react';

interface PaymentMethodsStripProps {
  language?: string;
  compact?: boolean;
}

const VisaLogo: React.FC = () => (
  <svg
    viewBox="0 0 48 30"
    className="w-9 h-6 flex-shrink-0 rounded-md shadow-xs"
    aria-hidden="true"
  >
    <rect width="48" height="30" rx="6" fill="#1434CB" />
    <path d="M0 0h16l-6 9H0V0z" fill="#F7B600" opacity="0.95" />
    <text
      x="25"
      y="20.5"
      textAnchor="middle"
      fill="#FFFFFF"
      fontSize="12.5"
      fontWeight="900"
      fontStyle="italic"
      fontFamily="Outfit, Arial, sans-serif"
      letterSpacing="0.6"
    >
      VISA
    </text>
  </svg>
);

const MastercardLogo: React.FC = () => (
  <svg
    viewBox="0 0 48 30"
    className="w-9 h-6 flex-shrink-0 rounded-md shadow-xs"
    aria-hidden="true"
  >
    <rect width="48" height="30" rx="6" fill="#1E293B" />
    <circle cx="19" cy="15" r="8" fill="#EB001B" />
    <circle cx="29" cy="15" r="8" fill="#F79E1B" />
    <path
      d="M24 8.75a8 8 0 0 1 0 12.5 8 8 0 0 1 0-12.5z"
      fill="#FF5F00"
    />
  </svg>
);

const EWalletLogo: React.FC = () => (
  <span className="w-12 h-6 flex-shrink-0 rounded-md bg-white border border-slate-200/80 shadow-xs px-1 py-0.5 flex items-center justify-center overflow-hidden">
    <img
      src="/logos/vodafone-cash.webp"
      alt=""
      aria-hidden="true"
      width={48}
      height={24}
      loading="eager"
      decoding="async"
      onError={(e) => {
        if (!e.currentTarget.src.endsWith('/logos/vodafone-cash.png')) {
          e.currentTarget.src = '/logos/vodafone-cash.png';
        }
      }}
      className="w-full h-full object-contain"
    />
  </span>
);

const InstaPayLogo: React.FC = () => (
  <span className="w-10 h-6 flex-shrink-0 rounded-md bg-white border border-slate-200/80 shadow-xs px-1 py-0.5 flex items-center justify-center overflow-hidden">
    <img
      src="/logos/instapay.webp"
      alt=""
      aria-hidden="true"
      width={40}
      height={24}
      loading="eager"
      decoding="async"
      onError={(e) => {
        if (!e.currentTarget.src.endsWith('/logos/instapay.png')) {
          e.currentTarget.src = '/logos/instapay.png';
        }
      }}
      className="w-full h-full object-contain"
    />
  </span>
);

export const PaymentMethodsStrip: React.FC<PaymentMethodsStripProps> = ({
  language = 'ar',
  compact = false
}) => {
  const ar = language === 'ar';

  const methods = [
    {
      id: 'visa',
      label: ar ? 'فيزا' : 'Visa',
      logo: <VisaLogo />,
      accentClass: 'hover:border-blue-400 hover:bg-blue-50/70',
      animClass: 'joe-pay-badge-a',
      delay: '0s'
    },
    {
      id: 'mastercard',
      label: ar ? 'ماستر كارد' : 'Mastercard',
      logo: <MastercardLogo />,
      accentClass: 'hover:border-orange-400 hover:bg-orange-50/70',
      animClass: 'joe-pay-badge-b',
      delay: '1.2s'
    },
    {
      id: 'ewallet',
      label: ar ? 'محفظة إلكترونية' : 'E-Wallet',
      logo: <EWalletLogo />,
      accentClass: 'hover:border-rose-400 hover:bg-rose-50/70',
      animClass: 'joe-pay-badge-a',
      delay: '2.4s'
    },
    {
      id: 'instapay',
      label: ar ? 'إنستا باي' : 'InstaPay',
      logo: <InstaPayLogo />,
      accentClass: 'hover:border-purple-400 hover:bg-purple-50/70',
      animClass: 'joe-pay-badge-b',
      delay: '3.6s'
    }
  ];

  return (
    <div
      className={`joe-pay-group relative overflow-hidden rounded-xl border border-amber-200/80 bg-gradient-to-br from-amber-50/60 via-white to-slate-50/90 ${
        compact ? 'p-2.5 space-y-2' : 'p-3 space-y-2.5'
      }`}
      aria-label={ar ? 'خيارات الدفع المتاحة' : 'Available payment options'}
    >
      {/* Subtle animated shimmer sweep across the background */}
      <div
        aria-hidden="true"
        className="pointer-events-none absolute inset-y-0 w-1/3 bg-gradient-to-r from-transparent via-amber-200/25 to-transparent joe-pay-sheen"
      />

      <div className="relative z-10 flex items-center justify-between gap-2 flex-wrap">
        <div className="flex items-center gap-1.5 text-[11px] font-extrabold text-slate-800">
          <span className="relative flex h-2 w-2 flex-shrink-0" aria-hidden="true">
            <span className="animate-ping absolute inline-flex h-full w-full rounded-full bg-emerald-400 opacity-75" />
            <span className="relative inline-flex rounded-full h-2 w-2 bg-emerald-600" />
          </span>
          <span>{ar ? 'خيارات الدفع المتاحة:' : 'Available payment options:'}</span>
        </div>
        <span className="inline-flex items-center gap-1 px-2 py-0.5 rounded-full bg-emerald-50 border border-emerald-200/80 text-[10px] font-bold text-emerald-700">
          <ShieldCheck className="w-3 h-3" />
          <span>{ar ? 'دفع آمن وفوري' : 'Secure & instant'}</span>
        </span>
      </div>

      {/* Animated Payment Method Badges */}
      <div className="relative z-10 grid grid-cols-2 gap-2">
        {methods.map((method) => (
          <div
            key={method.id}
            style={{ animationDelay: method.delay }}
            className={`relative overflow-hidden flex items-center gap-2 px-2.5 py-1.5 rounded-xl bg-white/95 border border-slate-200/90 shadow-xs transition-all duration-300 ${method.animClass} ${method.accentClass}`}
          >
            {method.logo}
            <span className="text-[11px] font-extrabold text-slate-800 leading-tight truncate">
              {method.label}
            </span>
          </div>
        ))}
      </div>
    </div>
  );
};
