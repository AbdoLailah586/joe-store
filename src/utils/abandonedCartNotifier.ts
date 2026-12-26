/**
 * Browser Notification reminder for anonymous storefront visitors whose phone number
 * is NOT available (so they cannot receive WhatsApp abandoned-cart follow-ups).
 *
 * Strictly opt-in (permission requested only on explicit user click).
 * Respects a single reminder per cart signature to avoid spamming.
 */

const NOTIFIED_SIG_KEY = 'joe_browser_cart_notified_sig';
const IDLE_DELAY_MS = 20 * 60 * 1000; // 20 minutes idle

export function isBrowserNotificationSupported(): boolean {
  return typeof window !== 'undefined' && 'Notification' in window;
}

export function getBrowserNotificationPermission(): NotificationPermission | 'unsupported' {
  if (!isBrowserNotificationSupported()) return 'unsupported';
  return Notification.permission;
}

export async function requestCartBrowserNotificationPermission(): Promise<NotificationPermission | 'unsupported'> {
  if (!isBrowserNotificationSupported()) return 'unsupported';
  try {
    return await Notification.requestPermission();
  } catch {
    return Notification.permission || 'denied';
  }
}

export function buildCartSignature(items: Array<{ product: { id: string }; quantity: number }>): string {
  if (!Array.isArray(items) || !items.length) return '';
  return items
    .map(i => `${i.product.id}:${i.quantity}`)
    .sort()
    .join('|');
}

export function scheduleAnonymousCartBrowserReminder(params: {
  items: Array<{ product: { id: string; name_ar?: string; name_en?: string }; quantity: number }>;
  hasCustomerPhone: boolean;
  language?: 'ar' | 'en';
  delayMs?: number;
}): () => void {
  const { items, hasCustomerPhone, language = 'ar', delayMs = IDLE_DELAY_MS } = params;
  // Customers WITH a phone number receive WhatsApp follow-up instead of browser notifications
  if (hasCustomerPhone || !items.length || !isBrowserNotificationSupported()) return () => {};
  if (Notification.permission !== 'granted') return () => {};

  const sig = buildCartSignature(items);
  try {
    if (localStorage.getItem(NOTIFIED_SIG_KEY) === sig) return () => {};
  } catch {}

  const count = items.reduce((sum, i) => sum + (Number(i.quantity) || 1), 0);
  const timer = window.setTimeout(() => {
    try {
      if (Notification.permission !== 'granted') return;
      if (localStorage.getItem(NOTIFIED_SIG_KEY) === sig) return;
      const title = language === 'ar' ? 'سلتك في جو ستور مستنياك 🛍️' : 'Your JOE Store cart is waiting 🛍️';
      const body =
        language === 'ar'
          ? `عندك ${count} منتج في السلة — اضغط هنا عشان تراجعها وتكمل طلبك قبل ما تخلص.`
          : `You have ${count} item(s) waiting in your cart — tap to review and complete your order.`;
      const notif = new Notification(title, {
        body,
        icon: '/logo-og.jpg',
        tag: 'joe-abandoned-cart',
      });
      notif.onclick = () => {
        window.focus();
        window.location.href = '/cart';
        notif.close();
      };
      localStorage.setItem(NOTIFIED_SIG_KEY, sig);
    } catch {}
  }, delayMs);

  return () => window.clearTimeout(timer);
}
