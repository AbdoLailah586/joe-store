#!/usr/bin/env node
/**
 * JOE STORE - Restore Neon Backup ZIP into a fresh PostgreSQL database,
 * strip duplicated base64 blobs (`specs.__product_data.recorded_images`),
 * and offload legacy base64 product images either to S3 Object Storage or static files.
 */
import fs from 'node:fs';
import path from 'node:path';
import { execFileSync } from 'node:child_process';
import { createHash } from 'node:crypto';
import { neon } from '@neondatabase/serverless';
import { unzipSync, strFromU8 } from 'fflate';
import { loadLocalEnv } from './neon_backup_helpers.mjs';
import {
  buildPublicMediaUrl,
  normalizeMediaContentType,
  presignMediaPutUrl,
  resolveMediaConfig
} from '../lib/mediaStorage.js';

const MIME_EXT = {
  'image/webp': 'webp',
  'image/jpeg': 'jpg',
  'image/png': 'png',
  'image/gif': 'gif',
  'image/avif': 'avif'
};

const RESTORE_ORDER = [
  'users',
  'categories',
  'products',
  'customers',
  'orders',
  'support_tickets',
  'app_sessions',
  'active_carts',
  'audit_log',
  'background_jobs',
  'cover_catalog_additions',
  'cover_catalog_overrides',
  'customer_activity',
  'data_breach_reports',
  'delivery_refusals',
  'email_verifications',
  'password_reset_tokens',
  'payment_transactions',
  'product_reviews',
  'screen_catalog_additions',
  'security_rate_limits',
  'store_settings',
  'supplier_quotes',
  'support_messages',
  'system_alerts',
  'visitor_sessions',
  'whatsapp_notifications',
  'wishlist_events'
];

function parseCliArgs(argv) {
  const args = argv.slice(2);
  let zipPath = '';
  let targetUrl = '';
  let imageMode = 'auto'; // 's3' | 'local' | 'keep' | 'auto'
  let dryRun = false;

  for (let i = 0; i < args.length; i++) {
    const a = args[i];
    if (a === '--zip' && args[i + 1]) zipPath = args[++i];
    else if (a === '--target' && args[i + 1]) targetUrl = args[++i];
    else if (a === '--images' && args[i + 1]) imageMode = args[++i];
    else if (a === '--dry-run') dryRun = true;
  }
  return { zipPath, targetUrl, imageMode, dryRun };
}

function findLatestBackupZip() {
  const dir = path.resolve(process.cwd(), 'backups');
  if (!fs.existsSync(dir)) return '';
  const files = fs
    .readdirSync(dir)
    .filter((f) => /^joestore_neon_backup_.*\.zip$/i.test(f))
    .sort()
    .reverse();
  return files[0] ? path.join(dir, files[0]) : '';
}

/**
 * Uploads or writes a decoded base64 image and returns its compact public URL.
 */
async function offloadDataImage(dataUri, productId, idx, mode, mediaConfig) {
  const m = String(dataUri || '')
    .trim()
    .match(/^data:(image\/(?:png|jpeg|jpg|webp|gif|avif));base64,([A-Za-z0-9+/=\s]+)$/i);
  if (!m) return dataUri;
  const contentType = normalizeMediaContentType(m[1]);
  if (!contentType) return dataUri;
  const buffer = Buffer.from(m[2].replace(/\s+/g, ''), 'base64');
  const ext = MIME_EXT[contentType] || 'webp';
  const digest = createHash('sha1').update(buffer).digest('hex').slice(0, 10);

  if (mode === 's3' && mediaConfig?.configured) {
    const key = `products/migrated/${productId}-${idx}-${digest}.${ext}`;
    const presigned = presignMediaPutUrl(mediaConfig, { key, contentType });
    const putRes = await fetch(presigned.uploadUrl, {
      method: 'PUT',
      headers: presigned.headers,
      body: buffer
    });
    if (!putRes.ok) {
      throw new Error(`S3 upload failed (${putRes.status}) for ${key}`);
    }
    return buildPublicMediaUrl(mediaConfig, key);
  }

  const relDir = path.join('public', 'product-images', 'migrated');
  const fileName = `${productId.replace(/[^a-zA-Z0-9_-]/g, '_')}-${idx}-${digest}.${ext}`;
  const outPath = path.resolve(process.cwd(), relDir, fileName);
  fs.mkdirSync(path.dirname(outPath), { recursive: true });
  fs.writeFileSync(outPath, buffer);
  return `/product-images/migrated/${fileName}`;
}

/**
 * Strips duplicated image arrays inside `specs.__product_data` and migrates legacy `data:image` blobs.
 */
async function optimizeProductRows(rows, imageMode, mediaConfig, dryRun) {
  let migratedCount = 0;
  let strippedSpecsCount = 0;
  const cleaned = [];

  for (const row of rows) {
    const copy = { ...row };
    if (copy.specs && typeof copy.specs === 'object' && !Array.isArray(copy.specs)) {
      const nextSpecs = { ...copy.specs };
      let pd = nextSpecs.__product_data;
      if (typeof pd === 'string') {
        try {
          pd = JSON.parse(pd);
        } catch {}
      }
      if (pd && typeof pd === 'object' && !Array.isArray(pd)) {
        if ('recorded_images' in pd || 'images' in pd) {
          const nextPd = { ...pd };
          delete nextPd.recorded_images;
          delete nextPd.images;
          nextSpecs.__product_data = nextPd;
          strippedSpecsCount++;
        }
      }
      copy.specs = nextSpecs;
    }

    if (imageMode !== 'keep' && Array.isArray(copy.images)) {
      const nextImages = [];
      for (let i = 0; i < copy.images.length; i++) {
        const img = copy.images[i];
        if (typeof img === 'string' && img.startsWith('data:image/')) {
          if (dryRun) {
            nextImages.push(`/product-images/migrated/${copy.id}-${i}.webp`);
          } else {
            const url = await offloadDataImage(img, copy.id, i, imageMode, mediaConfig);
            nextImages.push(url);
          }
          migratedCount++;
        } else {
          nextImages.push(img);
        }
      }
      copy.images = nextImages;
    }
    cleaned.push(copy);
  }

  return { rows: cleaned, migratedCount, strippedSpecsCount };
}

/**
 * Runs repo schema scripts and SQL migrations against the target database.
 */
async function ensureFullTargetSchema(targetUrl, dumpSqlText, sql) {
  const childEnv = { ...process.env, DATABASE_URL: targetUrl, VITE_DATABASE_URL: targetUrl };
  const schemaScripts = [
    'scripts/init_schema.js',
    'scripts/init_auth_schema.js',
    'scripts/init_dashboard_guide_schema.js',
    'scripts/create_reviews_table.mjs',
    'scripts/apply_hardening_migration.mjs'
  ];
  for (const script of schemaScripts) {
    if (fs.existsSync(script)) {
      console.log(`  Running ${script}...`);
      execFileSync(process.execPath, [script], { env: childEnv, stdio: 'inherit' });
    }
  }

  const migDir = path.resolve(process.cwd(), 'migrations');
  if (fs.existsSync(migDir)) {
    const files = fs.readdirSync(migDir).filter((f) => f.endsWith('.sql')).sort();
    for (const file of files) {
      const raw = fs.readFileSync(path.join(migDir, file), 'utf8');
      const cleaned = raw.replace(/^\s*BEGIN\s*;/gim, '').replace(/^\s*COMMIT\s*;/gim, '');
      const stmts = [];
      let buf = '';
      let inDo = false;
      for (const line of cleaned.split(/\r?\n/)) {
        const trimmed = line.trim();
        if (!trimmed || trimmed.startsWith('--')) continue;
        if (/\bDO\s+\$\$/i.test(trimmed)) inDo = true;
        buf += line + '\n';
        if (inDo && /\$\$\s*;/.test(trimmed)) {
          stmts.push(buf.trim());
          buf = '';
          inDo = false;
        } else if (!inDo && trimmed.endsWith(';')) {
          stmts.push(buf.trim());
          buf = '';
        }
      }
      if (buf.trim()) stmts.push(buf.trim());
      for (const s of stmts) {
        await sql.query(s);
      }
      console.log(`  Applied migration ${file} (${stmts.length} statements)`);
    }
  }

  // Ensure any columns added dynamically at runtime also exist
  await sql.query(`ALTER TABLE visitor_sessions ADD COLUMN IF NOT EXISTS customer_email TEXT, ADD COLUMN IF NOT EXISTS metadata JSONB NOT NULL DEFAULT '{}'::jsonb, ADD COLUMN IF NOT EXISTS visit_count INTEGER NOT NULL DEFAULT 1;`);
  const createMatches = dumpSqlText.match(/CREATE TABLE IF NOT EXISTS [^;]+;/g) || [];
  for (const ddl of createMatches) {
    if (/CREATE TABLE IF NOT EXISTS\s+"?scraped_products"?/i.test(ddl)) continue;
    await sql.query(ddl);
  }
}

async function insertTableRows(sql, tableName, rows) {
  if (!rows.length) return 0;
  const colsRes = await sql.query(
    `SELECT column_name, data_type, udt_name
     FROM information_schema.columns
     WHERE table_schema = 'public' AND table_name = $1
     ORDER BY ordinal_position ASC`,
    [tableName]
  );
  if (!colsRes.length) {
    throw new Error(`Target table "${tableName}" has no columns`);
  }

  const colNames = colsRes.map((c) => c.column_name);
  const recordCols = colsRes.map((c) => {
    let pgType = c.data_type;
    if (c.data_type === 'character' || c.data_type === 'character varying') {
      pgType = 'text';
    } else if (c.data_type === 'ARRAY' && c.udt_name?.startsWith('_')) {
      pgType = `${c.udt_name.slice(1)}[]`;
    } else if (c.data_type === 'USER-DEFINED') {
      pgType = c.udt_name;
    }
    return `"${c.column_name}" ${pgType}`;
  });
  const quotedColList = colNames.map((c) => `"${c}"`).join(', ');
  const selectColList = colNames.map((c) => `r."${c}"`).join(', ');

  const chunkSize = 100;
  let inserted = 0;
  for (let i = 0; i < rows.length; i += chunkSize) {
    const batch = rows.slice(i, i + chunkSize).map((row) => {
      const normalized = {};
      for (const c of colNames) {
        normalized[c] = row[c] === undefined ? null : row[c];
      }
      return normalized;
    });

    await sql.query(
      `INSERT INTO "${tableName}" (${quotedColList})
       SELECT ${selectColList}
       FROM jsonb_to_recordset($1::jsonb) AS r(${recordCols.join(', ')})
       ON CONFLICT DO NOTHING;`,
      [JSON.stringify(batch)]
    );
    inserted += batch.length;
  }
  return inserted;
}

async function main() {
  const env = loadLocalEnv();
  const cli = parseCliArgs(process.argv);
  const zipPath = path.resolve(cli.zipPath || findLatestBackupZip());
  if (!zipPath || !fs.existsSync(zipPath)) {
    throw new Error('Backup zip not found. Pass --zip <path-to-backup.zip>.');
  }

  const targetUrl = (cli.targetUrl || env.NEW_DATABASE_URL || '').trim();
  if (!cli.dryRun && !targetUrl) {
    throw new Error('Target DB URL required. Pass --target <NEW_DATABASE_URL> or use --dry-run.');
  }

  const mediaConfig = resolveMediaConfig(env);
  const resolvedImageMode = cli.imageMode === 'auto'
    ? (mediaConfig.configured ? 's3' : 'local')
    : cli.imageMode;

  console.log(`Reading backup archive: ${zipPath}`);
  const archiveBytes = fs.readFileSync(zipPath);
  const entries = unzipSync(new Uint8Array(archiveBytes));
  const manifest = JSON.parse(strFromU8(entries['manifest.json']));
  const dumpSqlText = entries['dump.sql'] ? strFromU8(entries['dump.sql']) : '';

  const tableEntries = {};
  for (const [name, bytes] of Object.entries(entries)) {
    if (name.startsWith('tables/') && name.endsWith('.json')) {
      const tableName = name.slice('tables/'.length, -'.json'.length);
      if (tableName === 'scraped_products') continue;
      tableEntries[tableName] = JSON.parse(strFromU8(bytes));
    }
  }

  if (tableEntries.products) {
    const origBytes = Buffer.byteLength(JSON.stringify(tableEntries.products), 'utf8');
    const opt = await optimizeProductRows(tableEntries.products, resolvedImageMode, mediaConfig, cli.dryRun);
    tableEntries.products = opt.rows;
    const nextBytes = Buffer.byteLength(JSON.stringify(tableEntries.products), 'utf8');
    console.log(
      `Products optimization (${resolvedImageMode}): ` +
      `migrated ${opt.migratedCount} base64 images, stripped ${opt.strippedSpecsCount} duplicate __product_data blobs ` +
      `(${(origBytes / 1024).toFixed(1)} KB -> ${(nextBytes / 1024).toFixed(1)} KB)`
    );
  }

  if (cli.dryRun) {
    console.log(`Dry run complete. Manifest tables=${manifest.tables_count}, total_rows=${manifest.total_rows}`);
    return;
  }

  const sql = neon(targetUrl);
  const versionCheck = await sql.query('SELECT version()');
  console.log(`Connected to target Neon DB: ${versionCheck[0].version.split(',')[0]}`);

  console.log('Ensuring schema, constraints, and indexes...');
  await ensureFullTargetSchema(targetUrl, dumpSqlText, sql);

  const orderedTables = [
    ...RESTORE_ORDER.filter((t) => tableEntries[t]),
    ...Object.keys(tableEntries).filter((t) => !RESTORE_ORDER.includes(t))
  ];

  for (const tableName of orderedTables) {
    const rows = tableEntries[tableName];
    const count = await insertTableRows(sql, tableName, rows);
    console.log(`  Restored "${tableName}": ${count} rows`);
  }

  // Sync SERIAL / BIGSERIAL sequences
  for (const seqTable of ['customer_activity', 'email_verifications']) {
    await sql.query(
      `SELECT setval(pg_get_serial_sequence($1, 'id'), COALESCE((SELECT MAX(id) FROM "${seqTable}"), 1), true);`,
      [seqTable]
    ).catch(() => {});
  }

  console.log('Restore & optimization completed successfully!');
}

main().catch((err) => {
  console.error('Restore failed:', err?.message || err);
  process.exit(1);
});
