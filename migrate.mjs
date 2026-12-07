// Importação única dos dados da antiga pasta .data para o Postgres/Blob.
// Usada pelo script scripts/migrate-data.mjs (local) e pela rota protegida
// /api/admin/migrate (produção, ativa só enquanto MIGRATION_TOKEN existir).
import { db, writeValue, saveMediaRecord } from './db.mjs';
import { storageMode } from './storage.mjs';
import { put } from '@vercel/blob';
import { mkdir, writeFile } from 'node:fs/promises';
import { join, basename } from 'node:path';

const asArray = (value) => (Array.isArray(value) ? value : []);

async function insertAll(client, table, items, idOf = (item) => item.id) {
  if (!items.length) return 0;
  const rows = items.map((item) => ({ id: String(idOf(item)), data: item }));
  await client.query(
    `insert into ${table} (id, data)
     select x->>'id', x->'data' from jsonb_array_elements($1::jsonb) with ordinality as t(x, n) order by n
     on conflict (id) do update set data = excluded.data, updated_at = now()`,
    [JSON.stringify(rows)],
  );
  return rows.length;
}

/** dataset = conteúdo dos JSONs de .data, já lidos. */
export async function importDataset(dataset) {
  const songs = asArray(dataset.songs).map((song) => ({ ...song, title: String(song.title || '').trim().toLocaleUpperCase('pt-BR') }));
  const actions = dataset.actions && typeof dataset.actions === 'object' ? dataset.actions : {};
  const counts = {};
  const client = await db().connect();
  try {
    await client.query('begin');
    counts.songs = await insertAll(client, 'songs', songs);
    counts.users = await insertAll(client, 'users', asArray(dataset.users));
    // Estes três estavam do mais novo para o mais antigo: inverte para o seq crescer com o tempo.
    counts.requests = await insertAll(client, 'requests', [...asArray(dataset.requests)].reverse());
    counts.notifications = await insertAll(client, 'notifications', [...asArray(dataset.notifications)].reverse());
    counts.audit = await insertAll(client, 'audit', [...asArray(dataset.audit)].reverse());
    counts.lessons = await insertAll(client, 'lessons', asArray(dataset.lessons));
    counts.events = await insertAll(client, 'events', asArray(actions.events));
    counts.practice = await insertAll(client, 'practice', Object.entries(actions.practice || {}).map(([id, list]) => ({ id, list: asArray(list) })));
    await client.query('commit');
  } catch (error) {
    await client.query('rollback').catch(() => {});
    throw error;
  } finally {
    client.release();
  }
  if (dataset.chords && typeof dataset.chords === 'object') { await writeValue('chords', dataset.chords); counts.chords = 1; }
  if (dataset.admin && dataset.admin.hash) { await writeValue('admin', dataset.admin); counts.admin = 1; }
  return counts;
}

/** Guarda um arquivo antigo mantendo exatamente o mesmo endereço /media/<tipo>/<arquivo>. */
export async function importMediaFile({ kind, file, base64, contentType }) {
  if (!['audio', 'profiles', 'lessons'].includes(kind)) throw new Error('Tipo de mídia inválido.');
  const name = basename(String(file));
  const buffer = Buffer.from(String(base64 || ''), 'base64');
  const path = `/media/${kind}/${name}`;
  if (storageMode === 'blob') {
    const blob = await put(`media/${kind}/${name}`, buffer, { access: 'public', addRandomSuffix: true, contentType });
    await saveMediaRecord(path, blob.url, contentType, buffer.length);
  } else {
    const dir = join(process.env.LOCAL_MEDIA_DIR || join(process.cwd(), '.data'), kind);
    await mkdir(dir, { recursive: true });
    await writeFile(join(dir, name), buffer);
    await saveMediaRecord(path, null, contentType, buffer.length);
  }
  return { path, size: buffer.length };
}
