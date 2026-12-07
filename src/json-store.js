import { randomUUID } from 'node:crypto';
import { rename, unlink, writeFile } from 'node:fs/promises';
import { setTimeout as wait } from 'node:timers/promises';

const retryableWindowsErrors = new Set(['EACCES', 'EBUSY', 'EPERM']);

export async function writeJsonResilient(target, value, options = {}) {
  const write = options.writeFile || writeFile;
  const move = options.rename || rename;
  const remove = options.unlink || unlink;
  const pause = options.wait || wait;
  const retries = Number.isInteger(options.retries) ? options.retries : 5;
  const serialized = JSON.stringify(value, null, 2);
  const temporary = `${target}.${process.pid}.${randomUUID()}.tmp`;

  await write(temporary, serialized, 'utf8');

  for (let attempt = 0; attempt <= retries; attempt += 1) {
    try {
      await move(temporary, target);
      return;
    } catch (error) {
      if (!retryableWindowsErrors.has(error?.code)) {
        await remove(temporary).catch(() => {});
        throw error;
      }
      if (attempt < retries) await pause(30 * (attempt + 1));
    }
  }

  // Alguns antivírus e indexadores do Windows bloqueiam por instantes a
  // substituição por rename. A fila serializada permite esta escrita final
  // sem concorrência e evita que o usuário perca a alteração.
  try {
    await write(target, serialized, 'utf8');
  } finally {
    await remove(temporary).catch(() => {});
  }
}

export function createJsonWriter(target, options = {}) {
  let queue = Promise.resolve();
  return async (value) => {
    const operation = queue.catch(() => {}).then(() => writeJsonResilient(target, value, options));
    queue = operation;
    await operation;
  };
}
