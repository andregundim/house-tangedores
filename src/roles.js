export const roleLabels={member:'Membro',minister:'Ministro de louvor',editor:'Editor de música',admin:'Administrador',student:'Aluno'};
export function userRoles(user){
  const values=Array.isArray(user?.roles)?user.roles:[user?.role];
  const roles=[...new Set(values.filter(role=>Object.hasOwn(roleLabels,role)))];
  return roles.length?roles:['pending'];
}
export function primaryRole(user){return ['admin','editor','minister','member','student','pending'].find(role=>userRoles(user).includes(role));}
export function hasUserRole(user,...roles){const own=userRoles(user);return roles.some(role=>own.includes(role));}
export function accessHasRole(access,...roles){return access?.legacyAdmin===true||hasUserRole(access?.user||access,...roles);}
export function studentOnly(user){return hasUserRole(user,'student')&&!hasUserRole(user,'admin','member','minister','editor');}
