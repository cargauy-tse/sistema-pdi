import { Persona } from "./models/Persona";
import { esCedulaValida, normalizarCedula } from "./cedula";

export type DatosPersona = {
  nroDocumento: string;
  primerNombre: string;
  segundoNombre?: string | null;
  primerApellido: string;
  segundoApellido?: string | null;
  fechaNacimiento: string; // YYYY-MM-DD
  sexo?: "M" | "F" | null;
};

export function esFechaValida(s: string): boolean {
  if (!/^\d{4}-\d{2}-\d{2}$/.test(s)) return false;
  const d = new Date(`${s}T00:00:00Z`);
  return !isNaN(d.getTime()) && d.toISOString().slice(0, 10) === s;
}

/** Valida y guarda (crea o reemplaza) una persona. Lanza Error con el motivo si los datos no sirven. */
export async function guardarPersona(datos: DatosPersona): Promise<Persona> {
  const nroDocumento = normalizarCedula(String(datos.nroDocumento ?? ""));
  if (!esCedulaValida(nroDocumento)) {
    throw new Error("nroDocumento debe tener entre 6 y 8 dígitos");
  }
  if (!datos.primerNombre?.trim() || !datos.primerApellido?.trim()) {
    throw new Error("primerNombre y primerApellido son obligatorios");
  }
  if (!esFechaValida(datos.fechaNacimiento ?? "")) {
    throw new Error("fechaNacimiento debe tener formato YYYY-MM-DD válido");
  }
  if (datos.sexo != null && datos.sexo !== "M" && datos.sexo !== "F") {
    throw new Error("sexo debe ser M o F");
  }
  const vacioANull = (s?: string | null) => (s?.trim() ? s.trim() : null);
  await Persona.upsert({
    nroDocumento,
    primerNombre: datos.primerNombre.trim(),
    segundoNombre: vacioANull(datos.segundoNombre),
    primerApellido: datos.primerApellido.trim(),
    segundoApellido: vacioANull(datos.segundoApellido),
    fechaNacimiento: datos.fechaNacimiento,
    sexo: datos.sexo ?? null,
  });
  return (await Persona.findByPk(nroDocumento))!;
}

/** Parte "Juan Pablo" en primero y resto ("Pablo"). */
function partir(texto: string): [string, string | null] {
  const [primero, ...resto] = texto.trim().split(/\s+/);
  return [primero ?? "", resto.length ? resto.join(" ") : null];
}

/**
 * Carga personas desde el mismo formato que PDI_PERSONAS en el núcleo:
 * `cedula;nombre;apellido;aaaa-mm-dd`, varias separadas por `|`.
 * Las entradas inválidas se ignoran (y se avisa por consola).
 */
export async function cargarDesdeDefinicion(
  definicion: string | undefined,
): Promise<number> {
  if (!definicion?.trim()) return 0;
  let cargadas = 0;
  for (const entrada of definicion.split("|")) {
    const campos = entrada.split(";");
    if (campos.length !== 4) {
      console.warn("PDI_PERSONAS: se ignora una entrada mal formada");
      continue;
    }
    const [primerNombre, segundoNombre] = partir(campos[1]);
    const [primerApellido, segundoApellido] = partir(campos[2]);
    try {
      await guardarPersona({
        nroDocumento: campos[0],
        primerNombre,
        segundoNombre,
        primerApellido,
        segundoApellido,
        fechaNacimiento: campos[3].trim(),
      });
      cargadas++;
    } catch (e) {
      console.warn(`PDI_PERSONAS: se ignora una entrada inválida (${(e as Error).message})`);
    }
  }
  return cargadas;
}
