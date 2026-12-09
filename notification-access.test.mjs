import test from 'node:test';
import assert from 'node:assert/strict';
import { notificationVisible } from './src/notification-access.js';
const access = {role:'member',user:{id:'novo',createdAt:'2026-12-08T12:00:00Z'}};
test('conta nova recebe notificações desde o instante do cadastro', () => {
  assert.equal(notificationVisible({createdAt:'2026-12-08T11:59:59Z'},access),false);
  assert.equal(notificationVisible({createdAt:'2026-12-08T12:00:00Z'},access),true);
  assert.equal(notificationVisible({createdAt:'2026-12-08T13:00:00Z'},access),true);
  assert.equal(notificationVisible({createdAt:'inválido'},access),false);
});
test('destinatários e administradores respeitam a data de cadastro', () => {
  const item={createdAt:'2026-12-08T13:00:00Z',recipientIds:['outro']};
  assert.equal(notificationVisible(item,access),false);
  assert.equal(notificationVisible({...item,recipientIds:['novo']},access),true);
  assert.equal(notificationVisible({...item,recipientIds:['legacy-admin']},{...access,role:'admin'}),true);
  assert.equal(notificationVisible({...item,createdAt:'2026-12-07T13:00:00Z'},{...access,role:'admin'}),false);
});
test('acesso legado sem cadastro continua compatível', () => {
  assert.equal(notificationVisible({createdAt:'2020-01-01',recipientIds:['legacy-admin']},{role:'admin',user:null}),true);
});
