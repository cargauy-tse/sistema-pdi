/** Cédula en un formato único: solo dígitos ("1.234.567-8" y "12345678" son la misma). */
export function normalizarCedula(ci: string): string {
  return ci.replace(/\D/g, "");
}

/** Cédula uruguaya: entre 6 y 8 dígitos contando el verificador. No se valida el dígito verificador. */
export function esCedulaValida(ci: string): boolean {
  return /^\d{6,8}$/.test(ci);
}
