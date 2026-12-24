import React from 'react';
import ReactDOM from 'react-dom/client';
import { App } from './App';
import { StoreProvider } from './context/StoreContext';
import { LanguageProvider } from './context/LanguageContext';
import { AuthProvider } from './context/AuthContext';
import { StoreErrorBoundary } from './components/StoreErrorBoundary';
import { initClientWatchdog } from './utils/clientWatchdog';
import './index.css';
import './storefront.css';
import { initPwa } from './services/pwa';
import { DetailsProvider } from './components/DetailsDialog';
import './details.css';
import './themes.css';

// Disable offline worker caching and unregister all legacy service workers & caches
initPwa(false);
initClientWatchdog();

if (typeof window !== 'undefined') {
  if ('serviceWorker' in navigator) {
    navigator.serviceWorker.getRegistrations().then(regs => {
      for (const reg of regs) {
        reg.unregister();
      }
    }).catch(() => {});
  }
  if ('caches' in window) {
    caches.keys().then(keys => {
      for (const key of keys) {
        caches.delete(key);
      }
    }).catch(() => {});
  }
  if (typeof indexedDB !== 'undefined') {
    try {
      indexedDB.deleteDatabase('joe-store-public-catalog');
    } catch {}
  }
  try {
    localStorage.removeItem('joe_store_products');
    localStorage.removeItem('joe_store_product_deletions');
    localStorage.removeItem('joe_store_catalog_ver');
    sessionStorage.removeItem('joe_store_products');
  } catch {}
}

ReactDOM.createRoot(document.getElementById('root') as HTMLElement).render(
  <React.StrictMode>
    <StoreErrorBoundary>
    <LanguageProvider>
      <AuthProvider>
        <StoreProvider>
          <DetailsProvider><App /></DetailsProvider>
        </StoreProvider>
      </AuthProvider>
    </LanguageProvider>
    </StoreErrorBoundary>
  </React.StrictMode>
);
