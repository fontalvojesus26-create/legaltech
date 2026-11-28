// Reglas puras: nunca confiar en un rol enviado por el navegador.
export const ROLES = Object.freeze(['abogado', 'auxiliar', 'secretaria']);
export const CLASSIFICATIONS = Object.freeze(['administrativo', 'trabajo', 'reservado', 'secreto_profesional']);
export const canCreateClient = role => ROLES.includes(role);
export const canCreateCase = role => role === 'abogado';
export const canAssign = (role, isOwner) => role === 'abogado' && isOwner === true;
export const canCreateTerm = role => ROLES.includes(role);
export const canValidateTerm = role => role === 'abogado';
export function canReadDocument(role, classification, reservedAccess = false) {
  if (role === 'abogado') return CLASSIFICATIONS.includes(classification);
  if (role === 'auxiliar') return ['administrativo', 'trabajo'].includes(classification) || (classification === 'reservado' && reservedAccess === true);
  if (role === 'secretaria') return classification === 'administrativo';
  return false;
}
export function canUploadDocument(role, classification) {
  if (!CLASSIFICATIONS.includes(classification)) return false;
  if (role === 'abogado') return true;
  if (role === 'auxiliar') return ['administrativo', 'trabajo'].includes(classification);
  return role === 'secretaria' && classification === 'administrativo';
}
export function canReadCase(role, assigned) {
  return ROLES.includes(role) && assigned === true;
}
