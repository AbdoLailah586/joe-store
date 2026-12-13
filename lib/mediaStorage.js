import { createHash, createHmac, randomBytes } from 'node:crypto';

const MIME_TO_EXT = {
  'image/webp': 'webp',
  'image/jpeg': 'jpg',
  'image/jpg': 'jpg',
  'image/png': 'png',
  'image/avif': 'avif',
  'image/gif': 'gif'
};

const ALLOWED_FOLDERS = new Set([
  'products',
  'banners',
  'reviews',
  'categories',
  'misc'
]);

const DEFAULT_CACHE_CONTROL = 'public, max-age=31536000, immutable';

export function resolveMediaConfig(env = process.env) {
  const endpoint = String(env.AWS_ENDPOINT_URL_S3 || '').trim().replace(/\/+$/, '');
  const region = String(env.AWS_REGION || 'eu-central-1').trim() || 'eu-central-1';
  const accessKeyId = String(env.AWS_ACCESS_KEY_ID || '').trim();
  const secretAccessKey = String(env.AWS_SECRET_ACCESS_KEY || '').trim();
  const bucket = String(env.MEDIA_BUCKET || 'joe-store-media').trim() || 'joe-store-media';
  const cdnBaseUrl = String(env.MEDIA_CDN_URL || '').trim().replace(/\/+$/, '');
  let host = '';
  if (endpoint) {
    try {
      host = new URL(endpoint).host;
    } catch {
      host = '';
    }
  }
  const configured = Boolean(endpoint && host && accessKeyId && secretAccessKey && bucket);
  return {
    configured,
    endpoint,
    host,
    region,
    accessKeyId,
    secretAccessKey,
    bucket,
    cdnBaseUrl
  };
}

export function normalizeMediaContentType(raw) {
  const ct = String(raw || '').split(';')[0].trim().toLowerCase();
  if (!Object.prototype.hasOwnProperty.call(MIME_TO_EXT, ct)) return null;
  return ct === 'image/jpg' ? 'image/jpeg' : ct;
}

export function buildMediaObjectKey(folder, contentType) {
  const safeFolder = ALLOWED_FOLDERS.has(folder) ? folder : 'products';
  const normType = normalizeMediaContentType(contentType);
  if (!normType) {
    throw new Error('نوع الصورة غير مدعوم. المسموح: WebP, JPEG, PNG, AVIF, GIF.');
  }
  const ext = MIME_TO_EXT[normType];
  const now = new Date();
  const yyyy = String(now.getUTCFullYear());
  const mm = String(now.getUTCMonth() + 1).padStart(2, '0');
  const stamp = now.getTime().toString(36);
  const rand = randomBytes(6).toString('hex');
  return `${safeFolder}/${yyyy}/${mm}/${stamp}-${rand}.${ext}`;
}

export function buildPublicMediaUrl(config, key) {
  const cleanKey = String(key || '').replace(/^\/+/, '');
  if (config.cdnBaseUrl) {
    return `${config.cdnBaseUrl}/${cleanKey}`;
  }
  return `${config.endpoint}/${config.bucket}/${cleanKey}`;
}

function sha256Hex(data) {
  return createHash('sha256').update(data).digest('hex');
}

function hmacSha256(key, data) {
  return createHmac('sha256', key).update(data, 'utf8').digest();
}

function rfc3986Encode(str) {
  return encodeURIComponent(str).replace(
    /[!'()*]/g,
    c => `%${c.charCodeAt(0).toString(16).toUpperCase()}`
  );
}

function encodeS3UriPath(path) {
  return path
    .split('/')
    .map(segment => rfc3986Encode(segment))
    .join('/');
}

function formatAmzDates(now = new Date()) {
  const iso = now.toISOString().replace(/[:-]|\.\d{3}/g, '');
  return { amzDate: iso, dateStamp: iso.slice(0, 8) };
}

function signingKey(secret, dateStamp, region) {
  const kDate = hmacSha256(`AWS4${secret}`, dateStamp);
  const kRegion = hmacSha256(kDate, region);
  const kService = hmacSha256(kRegion, 's3');
  return hmacSha256(kService, 'aws4_request');
}

function canonicalQuery(params) {
  return Object.keys(params)
    .sort()
    .map(k => `${rfc3986Encode(k)}=${rfc3986Encode(params[k])}`)
    .join('&');
}

/**
 * Generates an AWS S3 Signature V4 presigned PUT URL (path-style) for direct browser uploads
 * to Neon Object Storage, ensuring 0 image bytes pass through Vercel Serverless Functions.
 */
export function presignMediaPutUrl(config, options) {
  if (!config?.configured) {
    throw new Error('إعدادات تخزين الصور السحابي غير مكتملة.');
  }
  const contentType = normalizeMediaContentType(options?.contentType);
  if (!contentType) {
    throw new Error('صيغة الصورة غير مدعومة.');
  }
  const cacheControl = String(options?.cacheControl || DEFAULT_CACHE_CONTROL).trim() || DEFAULT_CACHE_CONTROL;
  const expiresInSeconds = Math.max(60, Math.min(900, Math.floor(options?.expiresInSeconds || 300)));
  const cleanKey = String(options?.key || '').replace(/^\/+/, '');
  const canonicalUri = encodeS3UriPath(`/${config.bucket}/${cleanKey}`);
  const { amzDate, dateStamp } = formatAmzDates(options?.now);
  const scope = `${dateStamp}/${config.region}/s3/aws4_request`;

  const queryParams = {
    'X-Amz-Algorithm': 'AWS4-HMAC-SHA256',
    'X-Amz-Credential': `${config.accessKeyId}/${scope}`,
    'X-Amz-Date': amzDate,
    'X-Amz-Expires': String(expiresInSeconds),
    'X-Amz-SignedHeaders': 'cache-control;content-type;host'
  };

  const canonicalHeaders =
    `cache-control:${cacheControl}\n` +
    `content-type:${contentType}\n` +
    `host:${config.host}\n`;

  const canonQuery = canonicalQuery(queryParams);
  const canonicalRequest = [
    'PUT',
    canonicalUri,
    canonQuery,
    canonicalHeaders,
    'cache-control;content-type;host',
    'UNSIGNED-PAYLOAD'
  ].join('\n');

  const stringToSign = [
    'AWS4-HMAC-SHA256',
    amzDate,
    scope,
    sha256Hex(canonicalRequest)
  ].join('\n');

  const sig = createHmac('sha256', signingKey(config.secretAccessKey, dateStamp, config.region))
    .update(stringToSign, 'utf8')
    .digest('hex');

  return {
    uploadUrl: `${config.endpoint}${canonicalUri}?${canonQuery}&X-Amz-Signature=${sig}`,
    publicUrl: buildPublicMediaUrl(config, cleanKey),
    key: cleanKey,
    method: 'PUT',
    headers: {
      'Content-Type': contentType,
      'Cache-Control': cacheControl
    },
    expiresInSeconds
  };
}

/**
 * Signs a server-to-S3 HTTP request using SigV4 with hashed payload.
 */
export function buildSignedS3Request(config, options) {
  if (!config?.configured) {
    throw new Error('إعدادات تخزين الصور السحابي غير مكتملة.');
  }
  const { amzDate, dateStamp } = formatAmzDates(options?.now);
  const scope = `${dateStamp}/${config.region}/s3/aws4_request`;
  const payload = options?.body ?? '';
  const payloadHash = sha256Hex(payload);
  const cleanPath = String(options?.path || '').startsWith('/') ? String(options.path) : `/${String(options?.path || '')}`;
  const canonicalUri = encodeS3UriPath(cleanPath);
  const canonQuery = options?.query ? canonicalQuery(options.query) : '';

  const baseHeaders = {
    host: config.host,
    'x-amz-content-sha256': payloadHash,
    'x-amz-date': amzDate
  };
  for (const [k, v] of Object.entries(options?.headers || {})) {
    baseHeaders[k.toLowerCase()] = String(v).trim();
  }
  const sortedKeys = Object.keys(baseHeaders).sort();
  const canonicalHeaders = sortedKeys.map(k => `${k}:${baseHeaders[k]}\n`).join('');
  const signedHeaders = sortedKeys.join(';');

  const canonicalRequest = [
    options.method,
    canonicalUri,
    canonQuery,
    canonicalHeaders,
    signedHeaders,
    payloadHash
  ].join('\n');

  const stringToSign = [
    'AWS4-HMAC-SHA256',
    amzDate,
    scope,
    sha256Hex(canonicalRequest)
  ].join('\n');

  const sig = createHmac('sha256', signingKey(config.secretAccessKey, dateStamp, config.region))
    .update(stringToSign, 'utf8')
    .digest('hex');

  const outHeaders = {};
  for (const k of sortedKeys) {
    if (k !== 'host') outHeaders[k] = baseHeaders[k];
  }
  outHeaders.Authorization =
    `AWS4-HMAC-SHA256 Credential=${config.accessKeyId}/${scope}, SignedHeaders=${signedHeaders}, Signature=${sig}`;

  const url = canonQuery
    ? `${config.endpoint}${canonicalUri}?${canonQuery}`
    : `${config.endpoint}${canonicalUri}`;
  return { url, headers: outHeaders };
}

export async function ensureBucketCors(config, allowedOrigins) {
  const rulesXml = allowedOrigins
    .map(origin => `<AllowedOrigin>${origin}</AllowedOrigin>`)
    .join('');
  const corsXml =
    `<?xml version="1.0" encoding="UTF-8"?>` +
    `<CORSConfiguration>` +
    `<CORSRule>` +
    `${rulesXml}` +
    `<AllowedMethod>GET</AllowedMethod>` +
    `<AllowedMethod>PUT</AllowedMethod>` +
    `<AllowedMethod>HEAD</AllowedMethod>` +
    `<AllowedHeader>*</AllowedHeader>` +
    `<ExposeHeader>ETag</ExposeHeader>` +
    `<MaxAgeSeconds>86400</MaxAgeSeconds>` +
    `</CORSRule>` +
    `</CORSConfiguration>`;
  const md5Base64 = createHash('md5').update(corsXml, 'utf8').digest('base64');
  const signed = buildSignedS3Request(config, {
    method: 'PUT',
    path: `/${config.bucket}`,
    query: { cors: '' },
    headers: {
      'content-type': 'application/xml',
      'content-md5': md5Base64
    },
    body: corsXml
  });
  const res = await fetch(signed.url, {
    method: 'PUT',
    headers: signed.headers,
    body: corsXml
  });
  const body = await res.text().catch(() => '');
  return { status: res.status, body };
}
