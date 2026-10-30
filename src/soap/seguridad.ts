import crypto from "node:crypto";

/**
 * WS-Security 1.0, UsernameToken Profile 1.0 con PasswordText: el cliente manda
 * usuario y clave en claro dentro de wsse:Security, así que el transporte tiene
 * que ser HTTPS (lo termina la plataforma, ver README).
 */
export const PASSWORD_TEXT =
  "http://docs.oasis-open.org/wss/2004/01/oasis-200401-wss-username-token-profile-1.0#PasswordText";

export type Credenciales = { usuario: string; clave: string };

type Entorno = Record<string, string | undefined>;

/**
 * Credenciales de PDI_WSS_USUARIO y PDI_WSS_CLAVE. Sin ninguna de las dos no se
 * exige autenticación, salvo en producción: ahí el nodo no arranca, para que un
 * olvido no deje el servicio abierto.
 */
export function credencialesDesdeEntorno(env: Entorno = process.env): Credenciales | null {
  const usuario = env.PDI_WSS_USUARIO?.trim() || undefined;
  const clave = env.PDI_WSS_CLAVE || undefined;
  if (!usuario !== !clave) {
    throw new Error("PDI_WSS_USUARIO y PDI_WSS_CLAVE van juntas: falta una de las dos");
  }
  if (usuario && clave) return { usuario, clave };
  if (env.NODE_ENV === "production") {
    throw new Error("En producción hay que definir PDI_WSS_USUARIO y PDI_WSS_CLAVE");
  }
  return null;
}

/** node-soap deja como string un elemento sin atributos y como { attributes, $value } uno con atributos. */
type Nodo = string | { $value?: unknown; attributes?: Record<string, string> } | undefined;

function valor(n: Nodo): string | undefined {
  const v = typeof n === "object" && n !== null ? n.$value : n;
  return typeof v === "string" ? v : undefined;
}

/** Compara sin filtrar por el tiempo cuántos caracteres coinciden (ni el largo). */
function iguales(a: string, b: string): boolean {
  const h = (s: string) => crypto.createHash("sha256").update(s, "utf8").digest();
  return crypto.timingSafeEqual(h(a), h(b));
}

/** Usuario y clave tal como llegaron en el UsernameToken (solo para depurar). */
export function credencialesRecibidas(security: unknown): { usuario?: string; clave?: string } {
  const token = (security as { UsernameToken?: Record<string, Nodo> } | undefined)?.UsernameToken;
  if (!token || typeof token !== "object") return {};
  return { usuario: valor(token.Username), clave: valor(token.Password) };
}

/** Si el encabezado wsse:Security (ya parseado por node-soap) trae un UsernameToken válido. */
export function tokenValido(security: unknown, esperado: Credenciales): boolean {
  const token = (security as { UsernameToken?: Record<string, Nodo> } | undefined)?.UsernameToken;
  if (!token || typeof token !== "object") return false;
  const password = token.Password;
  // sin Type el perfil asume PasswordText; PasswordDigest no se acepta
  const tipo = typeof password === "object" && password !== null ? password.attributes?.Type : undefined;
  if (tipo !== undefined && tipo !== PASSWORD_TEXT) return false;
  const usuario = valor(token.Username);
  const clave = valor(password);
  if (usuario === undefined || clave === undefined) return false;
  // las dos comparaciones siempre, para no revelar si el usuario existe
  const usuarioOk = iguales(usuario.trim(), esperado.usuario);
  const claveOk = iguales(clave, esperado.clave);
  return usuarioOk && claveOk;
}
