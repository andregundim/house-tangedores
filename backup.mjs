// Backup semanal do banco (rodado pela Vercel Cron, ver vercel.json).
// Exporta todas as tabelas para um JSON compactado e guarda no Blob PRIVADO
// "house-tangedores-backups". Mantém os últimos KEEP backups.
import { put, list, del } from '@vercel/blob';
import { gzipSync } from 'node:zlib';
import { query } from './db.mjs';

const TABLES = ['songs', 'users', 'requests', 'notifications', 'audit', 'lessons', 'events', 'practice'];
const KEEP = Number(process.env.BACKUP_KEEP || 12);

export async function runBackup() {
  const token = process.env.BACKUP_READ_WRITE_TOKEN;
  if (!token) throw new Error('BACKUP_READ_WRITE_TOKEN não configurada.');
  const snapshot = { app: 'house-tangedores', version: 1, createdAt: new Date().toISOString(), tables: {} };
  for (const table of TABLES) {
    const { rows } = await query(`select id, data from ${table} order by seq`);
    snapshot.tables[table] = rows;
  }
  snapshot.tables.kv = (await query('select key, data from kv order by key')).rows;
  snapshot.tables.media = (await query('select path, url, content_type, size, created_at from media order by created_at')).rows;

  const stamp = snapshot.createdAt.replace(/[:.]/g, '-');
  const body = gzipSync(Buffer.from(JSON.stringify(snapshot)));
  const saved = await put(`backups/house-tangedores-${stamp}.json.gz`, body, {
    access: 'private', token, contentType: 'application/gzip', addRandomSuffix: false, allowOverwrite: true,
  });

  // Remove os mais antigos, mantendo KEEP.
  const { blobs } = await list({ prefix: 'backups/', token, limit: 1000 });
  const old = blobs.sort((a, b) => new Date(b.uploadedAt) - new Date(a.uploadedAt)).slice(KEEP);
  if (old.length) await del(old.map((blob) => blob.url), { token });

  const counts = Object.fromEntries(Object.entries(snapshot.tables).map(([name, rows]) => [name, rows.length]));
  return { pathname: saved.pathname, bytes: body.length, counts, removed: old.length };
}
