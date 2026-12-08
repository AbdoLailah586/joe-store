import fs from 'node:fs';
import { randomBytes } from 'node:crypto';
import { neon } from '@neondatabase/serverless';

process.loadEnvFile('.env');
const rawUrl = process.env.DATABASE_URL_UNPOOLED || process.env.DATABASE_URL || process.env.VITE_DATABASE_URL || '';
if (!rawUrl) {
  console.error('❌ Missing DATABASE_URL');
  process.exit(1);
}
const url = new URL(rawUrl);
url.hostname = url.hostname.replace('-pooler.', '.');
const sql = neon(url.toString());

const sqlText = fs.readFileSync('migrations/20261208_scraped_catalog.sql', 'utf8');
const statements = sqlText
  .split(';')
  .map(s => s.replace(/^\s*--.*$/gm, '').trim())
  .filter(Boolean);

if (process.argv.includes('--apply')) {
  await sql.transaction(statements.map(s => sql.query(s)));
  console.log('✅ Applied scraped_catalog migration to Neon PostgreSQL (additive only).');
} else {
  const schema = 'joe_scraped_check_' + randomBytes(5).toString('hex');
  await sql.transaction([
    sql.query(`CREATE SCHEMA ${schema}`),
    sql.query(`SET LOCAL search_path TO ${schema}, public`),
    ...statements.filter(s => !/^CREATE EXTENSION/i.test(s)).map(s => sql.query(s)),
    sql.query(`DROP SCHEMA ${schema} CASCADE`)
  ]);
  console.log('✅ Dry-run migration passed in isolated test schema.');
}
