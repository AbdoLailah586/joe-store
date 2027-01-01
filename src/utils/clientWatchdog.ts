import { buildBrowserProofHeaders } from '../../lib/botShield.js';

export type ClientIncidentKind =
  | 'react_crash'
  | 'js_error'
  | 'unhandled_rejection'
  | 'slow_page';

export interface ClientIncidentPayload {
  kind: ClientIncidentKind;
  message: string;
  path: string;
  detail?: string;
  durationMs?: number;
}

const MAX_REPORTS_PER_PAGE = 5;
const SLOW_TTFB_THRESHOLD_MS = 8_000;
const SLOW_LOAD_THRESHOLD_MS = 15_000;
const SLOW_LCP_THRESHOLD_MS = 12_000;

const sentKeys = new Set<string>();
let sentCount = 0;
let initialized = false;

function safePath(): string {
  if (typeof window === 'undefined') return '/';
  return String(window.location?.pathname || '/').slice(0, 140);
}

const STALE_CHUNK_RELOAD_KEY = 'joe_chunk_reload_at';
const STALE_CHUNK_RELOAD_COOLDOWN_MS = 60_000;
const STALE_CHUNK_RELOAD_IN_PROGRESS_MS = 10_000;
const STALE_CHUNK_ERROR_RE = /Failed to fetch dynamically imported module|Importing a module script failed|error loading dynamically imported module|Unable to preload CSS|ChunkLoadError/i;
let lastReloadTriggeredAt = 0;

export function isStaleChunkLoadError(message: string): boolean {
  return STALE_CHUNK_ERROR_RE.test(String(message || '').trim());
}

export function isStaleChunkReloadInProgress(nowMs = Date.now()): boolean {
  return (
    lastReloadTriggeredAt > 0 &&
    nowMs >= lastReloadTriggeredAt &&
    nowMs - lastReloadTriggeredAt < STALE_CHUNK_RELOAD_IN_PROGRESS_MS
  );
}

/**
 * After a fresh Vercel deploy, already-open browser tabs still reference removed chunk hashes.
 * Reload once (guarded by a 60s sessionStorage cooldown) when online so shoppers recover seamlessly
 * without flashing a crash screen or spamming false-positive critical alerts.
 */
export function tryReloadForStaleChunk(nowMs = Date.now()): boolean {
  if (typeof window === 'undefined') return false;
  if (typeof navigator !== 'undefined' && navigator.onLine === false) return false;
  try {
    const storage = window.sessionStorage;
    const lastAttempt = Number(storage?.getItem(STALE_CHUNK_RELOAD_KEY) || 0);
    if (Number.isFinite(lastAttempt) && lastAttempt > 0 && nowMs - lastAttempt < STALE_CHUNK_RELOAD_COOLDOWN_MS) {
      return false;
    }
    storage?.setItem(STALE_CHUNK_RELOAD_KEY, String(nowMs));
  } catch {
    return false;
  }
  try {
    lastReloadTriggeredAt = nowMs;
    window.location.reload();
    return true;
  } catch {
    lastReloadTriggeredAt = 0;
    return false;
  }
}

function shouldIgnoreRuntimeMessage(message: string, filename = ''): boolean {
  const msg = String(message || '').trim();
  if (!msg) return true;
  if (/^Script error\.?$/i.test(msg) && !filename) return true;
  if (/ResizeObserver loop (limit exceeded|completed with undelivered notifications)/i.test(msg)) return true;
  return false;
}

export function resetClientWatchdogState(): void {
  sentKeys.clear();
  sentCount = 0;
  initialized = false;
  lastReloadTriggeredAt = 0;
}

export function reportClientIncident(payload: ClientIncidentPayload): void {
  if (typeof window === 'undefined' || typeof fetch !== 'function') return;
  if (sentCount >= MAX_REPORTS_PER_PAGE) return;

  const cleanMessage = String(payload.message || '').trim().slice(0, 320);
  if (!cleanMessage) return;
  const cleanPath = String(payload.path || safePath()).slice(0, 140);
  const key = `${payload.kind}:${cleanPath}:${cleanMessage.slice(0, 80)}`;
  if (sentKeys.has(key)) return;
  sentKeys.add(key);
  sentCount += 1;

  const body = JSON.stringify({
    method: 'reportClientIncident',
    args: [
      {
        kind: payload.kind,
        message: cleanMessage,
        path: cleanPath,
        detail: payload.detail ? String(payload.detail).slice(0, 600) : undefined,
        durationMs: Number.isFinite(payload.durationMs) ? Math.round(Number(payload.durationMs)) : undefined
      }
    ]
  });

  try {
    void fetch('/api/store', {
      method: 'POST',
      credentials: 'same-origin',
      keepalive: true,
      headers: {
        'Content-Type': 'application/json',
        ...buildBrowserProofHeaders()
      },
      body
    }).catch(() => {});
  } catch {}
}

export function reportBoundaryCrash(error: Error, componentStack?: string | null): void {
  reportClientIncident({
    kind: 'react_crash',
    message: error?.message || 'React ErrorBoundary caught crash',
    path: safePath(),
    detail: [error?.stack?.slice(0, 300), componentStack?.slice(0, 260)].filter(Boolean).join('\n')
  });
}

const MAX_REALISTIC_TIMING_MS = 60_000;

function inspectNavigationTiming(pageWasHidden: boolean): void {
  if (pageWasHidden || (typeof document !== 'undefined' && document.visibilityState !== 'visible')) return;
  if (typeof performance === 'undefined' || typeof performance.getEntriesByType !== 'function') return;
  try {
    const nav = performance.getEntriesByType('navigation')?.[0] as PerformanceNavigationTiming | undefined;
    if (!nav) return;
    const ttfbMs = nav.responseStart > nav.requestStart ? Math.round(nav.responseStart - nav.requestStart) : 0;
    const totalLoadMs = nav.loadEventEnd > nav.startTime ? Math.round(nav.loadEventEnd - nav.startTime) : 0;
    if (totalLoadMs >= SLOW_LOAD_THRESHOLD_MS && totalLoadMs <= MAX_REALISTIC_TIMING_MS) {
      reportClientIncident({
        kind: 'slow_page',
        message: `الصفحة أخدت ${(totalLoadMs / 1000).toFixed(1)} ثانية عشان تفتح كاملة`,
        path: safePath(),
        durationMs: totalLoadMs,
        detail: `ttfbMs=${ttfbMs}, domInteractiveMs=${Math.round(nav.domInteractive || 0)}, totalLoadMs=${totalLoadMs}`
      });
    } else if (ttfbMs >= SLOW_TTFB_THRESHOLD_MS && ttfbMs <= MAX_REALISTIC_TIMING_MS) {
      reportClientIncident({
        kind: 'slow_page',
        message: `السيرفر اتأخر ${(ttfbMs / 1000).toFixed(1)} ثانية قبل ما يبدأ يرد`,
        path: safePath(),
        durationMs: ttfbMs,
        detail: `ttfbMs=${ttfbMs}, totalLoadMs=${totalLoadMs}`
      });
    }
  } catch {}
}

export function initClientWatchdog(): () => void {
  if (typeof window === 'undefined' || initialized) return () => {};
  initialized = true;

  // Background tabs, phone lock, or bfcache restores inflate LCP/load timers artificially.
  let pageWasHidden = typeof document !== 'undefined' && document.visibilityState !== 'visible';
  const onVisibilityChange = () => {
    if (document.visibilityState === 'hidden') {
      pageWasHidden = true;
    }
  };
  if (typeof document !== 'undefined') {
    document.addEventListener('visibilitychange', onVisibilityChange);
  }

  const onError = (event: ErrorEvent) => {
    const msg = String(event?.message || event?.error?.message || '');
    const file = String(event?.filename || '');
    if (shouldIgnoreRuntimeMessage(msg, file)) return;
    if (isStaleChunkLoadError(msg) && (isStaleChunkReloadInProgress() || tryReloadForStaleChunk())) return;
    reportClientIncident({
      kind: 'js_error',
      message: msg || 'Uncaught JavaScript error',
      path: safePath(),
      detail: [
        file ? `${file}:${event?.lineno || 0}:${event?.colno || 0}` : '',
        event?.error?.stack ? String(event.error.stack).slice(0, 350) : ''
      ].filter(Boolean).join('\n')
    });
  };

  const onRejection = (event: PromiseRejectionEvent) => {
    const reason = event?.reason;
    const msg = reason instanceof Error
      ? reason.message
      : typeof reason === 'string'
        ? reason
        : 'Unhandled promise rejection';
    if (shouldIgnoreRuntimeMessage(msg)) return;
    if (isStaleChunkLoadError(msg) && (isStaleChunkReloadInProgress() || tryReloadForStaleChunk())) return;
    reportClientIncident({
      kind: 'unhandled_rejection',
      message: msg,
      path: safePath(),
      detail: reason instanceof Error && reason.stack ? String(reason.stack).slice(0, 350) : undefined
    });
  };

  const onPreloadError = () => {
    // Do NOT call event.preventDefault(): Vite's __vitePreload resolves to `undefined`
    // when prevented, causing lazy `import(...).then(m => ({ default: m.Catalog }))`
    // to throw `TypeError: Cannot read properties of undefined (reading 'Catalog')`
    // instead of a stale-chunk error that StoreErrorBoundary can recognize.
    tryReloadForStaleChunk();
  };

  window.addEventListener('error', onError);
  window.addEventListener('unhandledrejection', onRejection);
  window.addEventListener('vite:preloadError', onPreloadError);

  const onLoad = () => {
    window.setTimeout(() => inspectNavigationTiming(pageWasHidden), 1500);
  };
  if (document.readyState === 'complete') {
    window.setTimeout(() => inspectNavigationTiming(pageWasHidden), 1500);
  } else {
    window.addEventListener('load', onLoad, { once: true });
  }

  let lcpObserver: PerformanceObserver | null = null;
  if (typeof PerformanceObserver !== 'undefined') {
    try {
      lcpObserver = new PerformanceObserver((list) => {
        if (pageWasHidden || (typeof document !== 'undefined' && document.visibilityState !== 'visible')) return;
        const entries = list.getEntries();
        const last = entries[entries.length - 1];
        if (last && last.startTime >= SLOW_LCP_THRESHOLD_MS && last.startTime <= MAX_REALISTIC_TIMING_MS) {
          reportClientIncident({
            kind: 'slow_page',
            message: `المحتوى الرئيسي للصفحة اتأخر ${(last.startTime / 1000).toFixed(1)} ثانية`,
            path: safePath(),
            durationMs: Math.round(last.startTime),
            detail: `lcpMs=${Math.round(last.startTime)}`
          });
        }
      });
      lcpObserver.observe({ type: 'largest-contentful-paint', buffered: true });
    } catch {}
  }

  return () => {
    window.removeEventListener('error', onError);
    window.removeEventListener('unhandledrejection', onRejection);
    window.removeEventListener('vite:preloadError', onPreloadError);
    window.removeEventListener('load', onLoad);
    if (typeof document !== 'undefined') {
      document.removeEventListener('visibilitychange', onVisibilityChange);
    }
    try { lcpObserver?.disconnect(); } catch {}
    initialized = false;
  };
}
