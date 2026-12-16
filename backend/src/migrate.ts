import { readFile } from 'node:fs/promises';
import { fileURLToPath } from 'node:url';
import path from 'node:path';
import dotenv from 'dotenv';
import { Pool } from 'pg';

dotenv.config();

const databaseUrl = process.env.DATABASE_URL;
if (!databaseUrl) {
  throw new Error('DATABASE_URL must be set before running the database migration.');
}

function buildConnectionString(url: string): string {
  if (!url) return url;
  const hasSslMode = /[?&]sslmode=/.test(url);
  if (hasSslMode) return url;
  const separator = url.includes('?') ? '&' : '?';
  // Use 'require' for cloud PostgreSQL (Render, etc.) with self-signed certs
  // The pool's ssl config with rejectUnauthorized: false handles cert validation
  return `${url}${separator}sslmode=require`;
}

const pool = new Pool({
  connectionString: buildConnectionString(databaseUrl),
  ssl: process.env.PGSSL === 'false' ? false : { rejectUnauthorized: false },
});

try {
  const schema = await readFile(new URL('../supabase/schema.sql', import.meta.url), 'utf8');
  await pool.query(schema);
  await pool.query('SELECT 1 FROM public.users LIMIT 0');
  console.log('Database schema applied; public.users is accessible.');
} catch (error) {
  console.error('Database migration failed:', error);
  process.exitCode = 1;
} finally {
  await pool.end();
}