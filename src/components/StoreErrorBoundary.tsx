import React from 'react';
import { reportBoundaryCrash } from '../utils/clientWatchdog';

export class StoreErrorBoundary extends React.Component<
  { children: React.ReactNode },
  { failed: boolean }
> {
  state = { failed: false };

  static getDerivedStateFromError() {
    return { failed: true };
  }

  componentDidCatch(error: Error, info: React.ErrorInfo) {
    console.error('Store rendering failed', error, info.componentStack);
    reportBoundaryCrash(error, info.componentStack);
  }

  render() {
    if (this.state.failed) {
      const en =
        (typeof document !== 'undefined' && document.documentElement?.lang === 'en') ||
        (typeof localStorage !== 'undefined' && localStorage.getItem('joe_store_lang') === 'en');
      return (
        <main dir={en ? 'ltr' : 'rtl'} className="min-h-screen flex items-center justify-center bg-slate-50 text-slate-900 px-6 font-cairo">
          <div role="alert" className="max-w-md text-center space-y-5">
            <h1 className="text-2xl font-bold text-amber-700">{en ? 'Unable to load store' : 'تعذّر فتح المتجر'}</h1>
            <p>{en ? 'An error occurred while loading this page. Try reloading the store.' : 'حصل خطأ أثناء تحميل الصفحة. جرّب إعادة تحميل المتجر.'}</p>
            <button
              type="button"
              className="rounded-xl bg-amber-400 px-6 py-3 font-bold text-slate-950"
              onClick={() => window.location.reload()}
            >
              {en ? 'Try Again' : 'إعادة المحاولة'}
            </button>
          </div>
        </main>
      );
    }
    return this.props.children;
  }
}
