// Arquivos enviados (fotos, áudios, mídias das aulas).
// Em produção ficam no Vercel Blob; sem BLOB_READ_WRITE_TOKEN (uso local),
// ficam numa pasta do computador. Em ambos os casos o app continua usando os
// mesmos endereços /media/<tipo>/<arquivo>.
import { put, del, head } from '@vercel/blob';
import { mkdir, writeFile, unlink } from 'node:fs/promises';
import { join, basename, extname } from 'node:path';
import { randomUUID } from 'node:crypto';
import { findMedia, saveMediaRecord, deleteMediaRecord } from './db.mjs';

export const storageMode = process.env.BLOB_READ_WRITE_TOKEN ? 'blob' : 'local';
const localDir = process.env.LOCAL_MEDIA_DIR || join(process.cwd(), '.data');
export const MEDIA_KINDS = new Set(['audio', 'profiles', 'lessons', 'branding']);

export function mediaPath(kind, extension) {
  return `/media/${kind}/${randomUUID()}${extension}`;
}

/** Guarda um arquivo recebido pelo servidor e devolve o endereço /media/... */
export async function saveMedia(kind, extension, buffer, contentType) {
  const path = mediaPath(kind, extension);
  if (storageMode === 'blob') {
    const blob = await put(path.slice(1), buffer, { access: 'public', addRandomSuffix: true, contentType });
    await saveMediaRecord(path, blob.url, contentType, buffer.length);
  } else {
    await mkdir(join(localDir, kind), { recursive: true });
    await writeFile(join(localDir, kind, basename(path)), buffer);
    await saveMediaRecord(path, null, contentType, buffer.length);
  }
  return path;
}

/**
 * Registra um arquivo que o navegador enviou direto para o Blob.
 * Confirma no próprio Blob que o arquivo existe nesta loja antes de aceitar.
 */
export async function registerUploadedBlob(kind, blobUrl, fallbackExtension = '') {
  if (storageMode !== 'blob') throw new Error('Envio direto indisponível neste servidor.');
  const info = await head(String(blobUrl));
  const expectedPrefix = `media/${kind}/`;
  if (!info.pathname.startsWith(expectedPrefix) && !info.pathname.startsWith(`${kind}/`)) throw new Error('Arquivo enviado para o local errado.');
  const extension = (extname(info.pathname.replace(/-[A-Za-z0-9]{20,}(?=\.[^.]+$)/, '')) || fallbackExtension).toLowerCase();
  const path = mediaPath(kind, extension);
  await saveMediaRecord(path, info.url, info.contentType, info.size);
  return { path, url: info.url, size: info.size, contentType: info.contentType };
}

export async function deleteMedia(path) {
  if (!path) return;
  const url = await deleteMediaRecord(path).catch(() => null);
  if (url) await del(url).catch(() => {});
  else if (storageMode === 'local') await unlink(join(localDir, path.split('/')[2] || '', basename(path))).catch(() => {});
}

/** Rota /media/:kind/:file — só para membros logados (o middleware vem antes). */
export async function serveMedia(req, res) {
  const kind = String(req.params.kind || '');
  const file = basename(String(req.params.file || ''));
  if (!MEDIA_KINDS.has(kind)) return res.status(404).end();
  const record = await findMedia(`/media/${kind}/${file}`);
  if (!record) return res.status(404).end();
  if (record.url) {
    res.setHeader('Cache-Control', 'private, max-age=300');
    return res.redirect(302, record.url);
  }
  res.sendFile(join(localDir, kind, file), (error) => { if (error && !res.headersSent) res.status(404).end(); });
}

/** Busca o conteúdo de um blob (usado na importação de .docx/.pdf/.pptx). */
export async function fetchBlobBuffer(blobUrl) {
  const info = await head(String(blobUrl));
  if (!info.pathname.startsWith('import/')) throw new Error('Arquivo de importação inválido.');
  const response = await fetch(info.url);
  if (!response.ok) throw new Error('Não foi possível ler o arquivo enviado.');
  return Buffer.from(await response.arrayBuffer());
}

export async function deleteBlob(blobUrl) {
  await del(String(blobUrl)).catch(() => {});
}
