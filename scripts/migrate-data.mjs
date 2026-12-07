// Copia o conteúdo da pasta .data antiga para o novo banco.
// Uso local:   DATABASE_URL=... node scripts/migrate-data.mjs caminho/para/.data
// Uso remoto:  MIGRATION_URL=https://.../api/admin/migrate MIGRATION_TOKEN=... node scripts/migrate-data.mjs caminho/para/.data
import { readFile, readdir } from 'node:fs/promises';
import { join, extname } from 'node:path';

const dataDir = process.argv[2] || '.data';
const read = async (name, fallback) => { try { return JSON.parse(await readFile(join(dataDir, name), 'utf8')); } catch { return fallback; } };
const types = { '.jpg': 'image/jpeg', '.jpeg': 'image/jpeg', '.png': 'image/png', '.webp': 'image/webp', '.gif': 'image/gif', '.mp4': 'video/mp4', '.webm': 'video/webm', '.mov': 'video/quicktime', '.m4v': 'video/x-m4v', '.mp3': 'audio/mpeg', '.wav': 'audio/wav', '.m4a': 'audio/mp4', '.aac': 'audio/aac', '.ogg': 'audio/ogg', '.oga': 'audio/ogg' };

const parts = [
  { songs: await read('songs.json', []) },
  {
    users: await read('users.json', []), requests: await read('requests.json', []), notifications: await read('notifications.json', []),
    audit: await read('audit.json', []), lessons: await read('lessons.json', []), actions: await read('actions.json', {}),
    chords: await read('chords.json', {}), admin: await read('admin.json', null),
  },
];
const media = [];
for (const kind of ['audio', 'profiles', 'lessons']) {
  const folder = join(dataDir, kind === 'lessons' ? 'lesson-media' : kind);
  let files = [];
  try { files = await readdir(folder); } catch {}
  for (const file of files) media.push({ kind, file, path: join(folder, file), contentType: types[extname(file).toLowerCase()] || 'application/octet-stream' });
}

if (process.env.MIGRATION_URL) {
  const send = async (body) => {
    const response = await fetch(process.env.MIGRATION_URL, { method: 'POST', headers: { 'Content-Type': 'application/json', 'x-migration-token': process.env.MIGRATION_TOKEN || '' }, body: JSON.stringify(body) });
    const text = await response.text();
    if (!response.ok) throw new Error(`${response.status} ${text.slice(0, 300)}`);
    return JSON.parse(text);
  };
  for (const dataset of parts) console.log('dados', await send({ dataset }));
  for (const item of media) console.log('mídia', item.kind, item.file, await send({ media: { kind: item.kind, file: item.file, contentType: item.contentType, base64: (await readFile(item.path)).toString('base64') } }));
} else {
  const { importDataset, importMediaFile } = await import('../migrate.mjs');
  for (const dataset of parts) console.log('dados', await importDataset(dataset));
  for (const item of media) console.log('mídia', item.kind, item.file, await importMediaFile({ kind: item.kind, file: item.file, contentType: item.contentType, base64: (await readFile(item.path)).toString('base64') }));
  const { db } = await import('../db.mjs');
  await db().end();
}
