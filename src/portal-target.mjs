// The static build replaces only the trusted target, never by reading the browser config.
export const productionProjectRef = 'wwiyzwsgtwctuyxgjyjj';
export const portalProjectRef = productionProjectRef;

export function projectOrigin(ref) {
  if (typeof ref !== 'string' || !/^[a-z0-9]{20}$/.test(ref)) throw Error('Referencia Supabase inválida');
  return `https://${ref}.supabase.co`;
}
