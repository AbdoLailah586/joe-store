import React from 'react';
import {
  isStaleChunkLoadError,
  isStaleChunkReloadInProgress,
  reportBoundaryCrash,
  tryReloadForStaleChunk
} from '../utils/clientWatchdog';

export class StoreErrorBoundary extends React.Component<
  { children: React.ReactNode },
  { failed: boolean; reloading: boolean }
> {
  state = { failed: false, reloading: false };

  static getDerivedStateFromError(error: Error) {
    return { failed: true, reloading: isStaleChunkLoadError(error?.message || '') };
  }

  componentDidCatch(error: Error, info: React.ErrorInfo) {
    if (isStaleChunkLoadError(error?.message || '') && (isStaleChunkReloadInProgress() || tryReloadForStaleChunk())) {
      this.setState({ reloading: true });
      return;
    }
    this.setState({ reloading: false });
    console.error('Store rendering failed', error, info.componentStack);
    reportBoundaryCrash(error, info.componentStack);
  }

  render() {
    if (this.state.failed) {
      const en =
        (typeof document !== 'undefined' && document.documentElement?.lang === 'en') ||
        (typeof localStorage !== 'undefined' && localStorage.getItem('joe_store_lang') === 'en');
      if (this.state.reloading) {
        return (
          <main dir={en ? 'ltr' : 'rtl'} className="min-h-screen flex items-center justify-center bg-slate-50 text-slate-900 px-6 font-cairo">
            <div role="status" className="max-w-md text-center space-y-4">
              <h1 className="text-xl font-bold text-amber-700">{en ? 'Updating store...' : 'جاري تحديث المتجر...'}</h1>
              <p className="text-slate-600">{en ? 'Loading the latest version for you.' : 'بنحمّل أحدث نسخة من الصفحة حالياً.'}</p>
            </div>
          </main>
        );
      }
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
