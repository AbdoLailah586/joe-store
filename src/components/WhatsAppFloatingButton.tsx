import React, { useState } from 'react';
import { MessageCircle, X, Send, Sparkles, Smartphone, HelpCircle, Truck } from 'lucide-react';
import { useStore } from '../context/StoreContext';
import { useLanguage } from '../context/LanguageContext';
import { generateWhatsAppWebLink } from '../utils/whatsappService';

export const WhatsAppFloatingButton: React.FC = () => {
  const { settings, currentTab } = useStore();
  const { isRTL, language } = useLanguage();
  const [isOpen, setIsOpen] = useState(false);
  const [customMsg, setCustomMsg] = useState('');

  const ar = language === 'ar';
  // If in admin dashboard, we can keep it subtle or hidden
  const quickQuestions = ar
    ? [
        { text: 'السلام عليكم، أريد الاستفسار عن هواتف iPhone المتوفرة وأسعارها اليوم.' },
        { text: 'مرحباً، أود السؤال عن مواعيد العمل وعنوان فرع JOE Store في المنصورة.' },
        { text: 'أريد معرفة تفاصيل الضمان وإمكانية فحص الجهاز قبل الاستلام.' },
        { text: 'أود تتبع شحنتي والتأكد من موعد وصول المندوب.' },
      ]
    : [
        { text: 'Hello, I would like to ask about available iPhones and today’s prices.' },
        { text: 'Hi, what are your working hours and branch address in El Mansoura?' },
        { text: 'Could you share warranty details and inspect-before-paying terms?' },
        { text: 'I would like to track my order and check courier delivery time.' },
      ];

  const handleSend = (text: string) => {
    const url = generateWhatsAppWebLink(settings.store_whatsapp, text);
    window.open(url, '_blank', 'noopener,noreferrer');
    setIsOpen(false);
  };

  return (
    <div className={`fixed bottom-20 md:bottom-6 z-40 flex flex-col ${isRTL ? 'left-4 items-start' : 'right-4 items-end'}`}>
      {/* Interactive Chat Popup */}
      {isOpen && (
        <div className="mb-3 w-80 sm:w-96 max-w-[calc(100vw-2rem)] max-h-[70vh] overflow-y-auto bg-white border border-emerald-500/40 rounded-3xl shadow-2xl text-slate-900 flex flex-col animate-in fade-in slide-in-from-bottom-5 duration-300">
          {/* Header */}
          <div className="p-4 bg-gradient-to-r from-emerald-700 to-teal-800 flex items-center justify-between text-on-brand">
            <div className="flex items-center gap-3">
              <div className="relative">
                <div className="w-10 h-10 rounded-full bg-slate-100 flex items-center justify-center">
                  <Smartphone className="w-5 h-5 text-emerald-800" />
                </div>
                <span className="absolute bottom-0 right-0 w-3 h-3 rounded-full bg-emerald-400 border-2 border-emerald-700" />
              </div>
              <div>
                <h3 className="font-bold text-sm font-cairo">{ar ? 'خدمة عملاء JOE Store' : 'JOE Store Customer Care'}</h3>
                <p className="text-[11px] text-emerald-100 flex items-center gap-1 font-cairo">
                  <span className="w-1.5 h-1.5 rounded-full bg-emerald-300 animate-pulse" />
                  <span>{ar ? 'استفسارات عن المنتجات والطلبات' : 'Product & Order Inquiries'}</span>
                </p>
              </div>
            </div>

            <button
              aria-label={ar ? 'إغلاق محادثة واتساب' : 'Close WhatsApp chat'}
              onClick={() => setIsOpen(false)}
              className="p-1 rounded-full hover:bg-white/10 text-on-brand"
            >
              <X className="w-5 h-5" />
            </button>
          </div>

          {/* Body */}
          <div className="p-4 space-y-3 bg-white">
            <div className="p-3 rounded-2xl bg-slate-100 border border-slate-200 text-xs text-slate-800 leading-relaxed font-cairo">
              {ar ? (
                <>أهلاً بك في متجر <strong>JOE Store</strong>! كيف يمكننا مساعدتك اليوم بخصوص الهواتف، الإكسسوارات، أو طلباتك؟</>
              ) : (
                <>Welcome to <strong>JOE Store</strong>! How can we help you today with phones, genuine accessories, or your orders?</>
              )}
            </div>

            {/* Quick Chips */}
            <div className="space-y-1.5">
              <p className="text-[10px] text-slate-600 font-bold uppercase tracking-wider font-cairo">
                {ar ? 'استفسارات سريعة شائعة:' : 'Quick Questions:'}
              </p>
              {quickQuestions.map((q, idx) => (
                <button
                  key={idx}
                  onClick={() => handleSend(q.text)}
                  className={`w-full ${isRTL ? 'text-right' : 'text-left'} p-2 rounded-xl bg-slate-100/80 hover:bg-emerald-500/15 border border-slate-200 hover:border-emerald-500/30 text-xs text-slate-600 transition-all flex items-center gap-2 group`}
                >
                  <span className="flex-1 line-clamp-1 group-hover:text-emerald-700">{q.text}</span>
                </button>
              ))}
            </div>

            {/* Custom Input */}
            <div className="pt-2 flex items-center gap-2">
              <input
                type="text"
                value={customMsg}
                onChange={(e) => setCustomMsg(e.target.value)}
                onKeyDown={(e) => e.key === 'Enter' && customMsg.trim() && handleSend(customMsg)}
                placeholder={ar ? 'اكتب رسالتك مباشرة...' : 'Type your message...'}
                className="flex-1 min-w-0 bg-slate-100 border border-slate-200 rounded-xl px-3 py-2 text-xs text-slate-900 placeholder-slate-500 focus:outline-none focus:border-emerald-500"
              />
              <button
                aria-label={ar ? 'فتح الرسالة في واتساب' : 'Send via WhatsApp'}
                disabled={!customMsg.trim()}
                onClick={() => customMsg.trim() && handleSend(customMsg)}
                className="p-2 rounded-xl bg-emerald-700 hover:bg-emerald-800 text-on-brand flex items-center justify-center transition-all disabled:opacity-50"
              >
                <Send className="w-4 h-4" />
              </button>
            </div>
          </div>
        </div>
      )}

      {/* Main Trigger Floating Button */}
      <button
        aria-label={language === 'ar' ? 'تواصل عبر واتساب' : 'Contact on WhatsApp'}
        aria-expanded={isOpen}
        onClick={() => setIsOpen(!isOpen)}
        className="group relative flex items-center justify-center gap-2.5 w-14 h-14 lg:w-auto lg:h-auto lg:px-4 lg:py-3 rounded-full bg-emerald-700 hover:bg-emerald-800 text-on-brand font-extrabold text-xs shadow-xl hover:scale-105 active:scale-95 transition-all duration-300 border border-emerald-300/40"
      >
        <span className="relative flex items-center justify-center">
          <MessageCircle className="w-6 h-6" />
          <span className="absolute -top-1 -right-1 w-2.5 h-2.5 rounded-full bg-white animate-ping" />
        </span>
        <span className="font-cairo hidden lg:inline-block">{language === 'ar' ? 'تواصل عبر واتساب' : 'Contact on WhatsApp'}</span>
      </button>
    </div>
  );
};
