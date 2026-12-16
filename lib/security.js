/**
 * Shared security utilities for JOE Store Edge Middleware, Vercel API routes, and Server modules.
 * Intentionally uses zero Node-only built-ins so it runs identically in Vercel Edge Runtime and Node.js.
 */

export const CANONICAL_ALLOWED_HOSTS = new Set([
  'www.joestore-eg.com',
  'joestore-eg.com',
  'www.joestore.eg',
  'joestore.eg',
  'joe-store-2026.vercel.app',
  'www.joe-store-2026.vercel.app',
  'localhost:5174',
  'localhost:3000',
  '127.0.0.1:5174',
  '127.0.0.1:3000'
]);

const VERCEL_PREVIEW_HOST_RE = /^joe-store-[a-z0-9-]{1,64}\.vercel\.app$/i;
const LOCAL_DEV_HOST_RE = /^(?:localhost|127\.0\.0\.1)(?::\d{1,5})?$/i;

export function normalizeHostCandidate(rawHost) {
  const first = String(Array.isArray(rawHost) ? rawHost[0] : rawHost || '')
    .split(',')[0]
    .trim()
    .toLowerCase();
  if (!first || first.length > 253) return '';
  if (/[\s\/\\@?#"'<>]/.test(first)) return '';
  return first;
}

export function isAllowedStoreHost(rawHost) {
  const host = normalizeHostCandidate(rawHost);
  if (!host) return false;
  return (
    CANONICAL_ALLOWED_HOSTS.has(host) ||
    VERCEL_PREVIEW_HOST_RE.test(host) ||
    LOCAL_DEV_HOST_RE.test(host)
  );
}

/**
 * Resolves the canonical request host without letting untrusted X-Forwarded-Host headers
 * poison CORS origin checks, password reset links, payment webhook URLs, or cached sitemaps/OG pages.
 */
export function resolveCanonicalHost(req, fallbackHost = 'www.joestore-eg.com') {
  const xfHost = normalizeHostCandidate(req?.headers?.['x-forwarded-host']);
  const directHost = normalizeHostCandidate(req?.headers?.host);
  if (xfHost && isAllowedStoreHost(xfHost)) return xfHost;
  if (directHost && isAllowedStoreHost(directHost)) return directHost;
  return fallbackHost;
}

export function resolveSafeOrigin(req, fallbackOrigin = 'https://www.joestore-eg.com') {
  let fallbackHost = 'www.joestore-eg.com';
  try {
    fallbackHost = new URL(fallbackOrigin).host || fallbackHost;
  } catch {}
  const host = resolveCanonicalHost(req, fallbackHost);
  if (!isAllowedStoreHost(host)) return fallbackOrigin;
  const rawProto = String(req?.headers?.['x-forwarded-proto'] || '').split(',')[0].trim().toLowerCase();
  const isLocal = LOCAL_DEV_HOST_RE.test(host);
  const proto = isLocal && rawProto === 'http' ? 'http' : 'https';
  return `${proto}://${host}`;
}

export function escapeHtml(raw) {
  if (raw === null || raw === undefined) return '';
  return String(raw)
    .replace(/&/g, '&amp;')
    .replace(/</g, '&lt;')
    .replace(/>/g, '&gt;')
    .replace(/"/g, '&quot;')
    .replace(/'/g, '&#39;');
}

/**
 * Serializes JSON safely for embedding inside HTML <script> or <script type="application/ld+json"> tags,
 * neutralizing </script> breakout and HTML parser injection vectors.
 */
export function safeJsonForHtmlScript(value) {
  return JSON.stringify(value)
    .replace(/</g, '\\u003c')
    .replace(/>/g, '\\u003e')
    .replace(/&/g, '\\u0026')
    .replace(/\u2028/g, '\\u2028')
    .replace(/\u2029/g, '\\u2029');
}

export function sanitizeExternalHttpUrl(raw, allowRelative = false) {
  if (typeof raw !== 'string') return '';
  const trimmed = raw.trim();
  if (!trimmed || /[\u0000-\u001f\u007f]/.test(trimmed)) return '';
  if (allowRelative && trimmed.startsWith('/') && !trimmed.startsWith('//')) {
    return trimmed;
  }
  try {
    const parsed = new URL(trimmed);
    if (parsed.protocol === 'https:' || parsed.protocol === 'http:') {
      return parsed.toString();
    }
  } catch {}
  return '';
}

export function sanitizeHexColor(raw, fallback = '#F59E0B') {
  const val = String(raw || '').trim();
  return /^#[0-9a-fA-F]{3}(?:[0-9a-fA-F]{3})?$/.test(val) ? val : fallback;
}

const UNSAFE_OBJECT_KEYS = new Set(['__proto__', 'constructor', 'prototype']);

/**
 * Recursively clones plain JSON objects/arrays while dropping prototype-pollution keys
 * and bounding recursion depth.
 */
export function stripUnsafeKeys(value, depth = 0) {
  if (depth > 16 || value === null || typeof value !== 'object') return value;
  if (Array.isArray(value)) {
    return value.map(item => stripUnsafeKeys(item, depth + 1));
  }
  const out = {};
  for (const key of Object.keys(value)) {
    if (UNSAFE_OBJECT_KEYS.has(key)) continue;
    out[key] = stripUnsafeKeys(value[key], depth + 1);
  }
  return out;
}

export function escapeCsvCell(val) {
  const raw = String(val ?? '').replace(/\r?\n+/g, ' ').trim();
  const guarded = /^[\s\uFEFF\xA0]*[=+\-@\t\r]/.test(raw) ? `'${raw}` : raw;
  return `"${guarded.replace(/"/g, '""')}"`;
}

export function isValidIpLiteral(ip) {
  const s = String(ip || '').trim();
  if (!s || s.length > 64) return false;
  return /^[a-fA-F0-9.:]+$/.test(s) && (s.includes('.') || s.includes(':'));
}

function isPrivateOrInternalIp(ip) {
  const s = String(ip || '').trim().toLowerCase();
  if (!s) return true;
  if (s === '::1' || s.startsWith('fc') || s.startsWith('fd') || s.startsWith('fe80:')) return true;
  if (/^127\./.test(s) || /^10\./.test(s) || /^192\.168\./.test(s) || /^169\.254\./.test(s)) return true;
  const m = /^172\.(\d{1,3})\./.exec(s);
  if (m && Number(m[1]) >= 16 && Number(m[1]) <= 31) return true;
  return false;
}

/**
 * Extracts client IP safely, preferring platform-managed single-IP headers over
 * attacker-controllable leftmost entries in X-Forwarded-For, while skipping internal proxy hops.
 */
export function extractTrustedClientIp(req) {
  try {
    const h = req?.headers || {};
    const directCandidates = [
      h['x-vercel-forwarded-for'],
      h['cf-connecting-ip'],
      h['x-real-ip']
    ];
    for (const candidate of directCandidates) {
      const val = String(Array.isArray(candidate) ? candidate[0] : candidate || '').split(',').pop()?.trim() || '';
      if (isValidIpLiteral(val)) return val;
    }

    const xff = h['x-forwarded-for'];
    if (xff) {
      const parts = String(Array.isArray(xff) ? xff[0] : xff)
        .split(',')
        .map(p => p.trim())
        .filter(isValidIpLiteral);
      // Rightmost public IP is appended by the edge reverse proxy; skip internal proxy hops (10.x, 192.168.x, etc.).
      for (let i = parts.length - 1; i >= 0; i--) {
        if (!isPrivateOrInternalIp(parts[i])) return parts[i];
      }
      if (parts.length > 0) return parts[parts.length - 1];
    }

    const remote = String(req?.socket?.remoteAddress || '').trim();
    if (isValidIpLiteral(remote)) return remote;
    return 'unknown';
  } catch {
    return 'unknown';
  }
}

export function isValidEmailAddress(raw) {
  if (typeof raw !== 'string') return false;
  const email = raw.trim();
  if (email.length < 5 || email.length > 254 || /[\r\n\u0000]/.test(email)) return false;
  return /^[^\s@<>()[\]\\,;:"']+@[^\s@<>()[\]\\,;:"']+\.[^\s@<>()[\]\\,;:"']{2,}$/.test(email);
}
