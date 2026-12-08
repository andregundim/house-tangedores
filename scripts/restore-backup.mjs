// Restaura um backup semanal (.json.gz) num banco Postgres com o esquema de supabase/schema.sql.
// Uso: DATABASE_URL=... node scripts/restore-backup.mjs caminho/house-tangedores-AAAA-MM-DD....json.gz
// ATENÇÃO: substitui todo o conteúdo atual das tabelas pelo do backup.
import { readFile } from 'node:fs/promises';
import { gunzipSync } from 'node:zlib';
import { db } from '../db.mjs';

const file = process.argv[2];
if (!file) { console.error('Informe o arquivo do backup.'); process.exit(1); }
const snapshot = JSON.parse(gunzipSync(await readFile(file)).toString('utf8'));
const tables = ['songs', 'users', 'requests', 'notifications', 'audit', 'lessons', 'events', 'practice'];
const client = await db().connect();
try {
  await client.query('begin');
  for (const table of tables) {
    const rows = snapshot.tables[table] || [];
    await client.query(`delete from ${table}`);
    if (rows.length) await client.query(`insert into ${table} (id, data) select x->>'id', x->'data' from jsonb_array_elements($1::jsonb) with ordinality t(x, n) order by n`, [JSON.stringify(rows)]);
    console.log(table, rows.length);
  }
  await client.query('delete from kv');
  for (const row of snapshot.tables.kv || []) await client.query('insert into kv (key, data) values ($1, $2::jsonb)', [row.key, JSON.stringify(row.data)]);
  await client.query('delete from media');
  for (const row of snapshot.tables.media || []) await client.query('insert into media (path, url, content_type, size, created_at) values ($1, $2, $3, $4, $5)', [row.path, row.url, row.content_type, row.size, row.created_at]);
  await client.query('delete from sessions');
  await client.query('commit');
  console.log('Backup restaurado de', snapshot.createdAt, '- todos precisarão entrar de novo.');
} catch (error) {
  await client.query('rollback').catch(() => {});
  throw error;
} finally {
  client.release();
  await db().end();
}
