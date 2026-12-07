import test from 'node:test';
import assert from 'node:assert/strict';
import { createJsonWriter, writeJsonResilient } from './src/json-store.js';

test('usa escrita direta quando o Windows bloqueia todas as renomeações', async () => {
  const writes = [];
  const removed = [];
  await writeJsonResilient('actions.json', { events: [{ id: 'culto' }] }, {
    retries: 2,
    writeFile: async (path, contents) => writes.push({ path, contents }),
    rename: async () => { const error = new Error('arquivo temporariamente bloqueado'); error.code = 'EPERM'; throw error; },
    unlink: async (path) => removed.push(path),
    wait: async () => {},
  });

  assert.equal(writes.length, 2);
  assert.match(writes[0].path, /^actions\.json\..+\.tmp$/);
  assert.equal(writes[1].path, 'actions.json');
  assert.deepEqual(JSON.parse(writes[1].contents), { events: [{ id: 'culto' }] });
  assert.equal(removed.length, 1);
});

test('a fila volta a aceitar gravações depois de uma falha', async () => {
  let first = true;
  const completed = [];
  const writer = createJsonWriter('actions.json', {
    retries: 0,
    writeFile: async (path, contents) => {
      if (first) { first = false; throw new Error('falha simulada'); }
      completed.push({ path, contents });
    },
    rename: async () => {},
    unlink: async () => {},
    wait: async () => {},
  });

  await assert.rejects(() => writer({ attempt: 1 }), /falha simulada/);
  await writer({ attempt: 2 });
  assert.equal(completed.length, 1);
  assert.deepEqual(JSON.parse(completed[0].contents), { attempt: 2 });
});
