// Notificações anteriores ao cadastro não pertencem à linha do tempo da conta.
export function notificationVisible(item, access) {
  const createdAt = Date.parse(access.user?.createdAt || '');
  if (Number.isFinite(createdAt)) {
    const at = Date.parse(item.createdAt || '');
    if (!Number.isFinite(at) || at < createdAt) return false;
  }
  const owner = access.user?.id || 'legacy-admin';
  const admin = access.role === 'admin' || Boolean(access.roles?.includes('admin'));
  return !Array.isArray(item.recipientIds) || !item.recipientIds.length ||
    item.recipientIds.includes(owner) || (admin && item.recipientIds.includes('legacy-admin'));
}
