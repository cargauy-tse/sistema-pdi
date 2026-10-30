import { esCedulaValida, normalizarCedula } from "../cedula";
import { Persona } from "../models/Persona";
import { type Credenciales, credencialesRecibidas, tokenValido } from "./seguridad";

export const NAMESPACE = "http://pdi.carga.uy/dnic/sbi/v1";
export const VERSION = "1.0.0";

/** SOAP Fault de negocio (faultcode Client) con el detalle ErrorServicio del WSDL. */
function fallaCliente(codigo: string, mensaje: string) {
  return {
    Fault: {
      faultcode: "soap:Client",
      faultstring: mensaje,
      detail: {
        ErrorServicio: {
          attributes: { xmlns: NAMESPACE },
          Codigo: codigo,
          Mensaje: mensaje,
        },
      },
      // SOAP 1.1: un Fault se devuelve con HTTP 500
      statusCode: 500,
    },
  };
}

function fallaServidor(mensaje: string) {
  return {
    Fault: { faultcode: "soap:Server", faultstring: mensaje, statusCode: 500 },
  };
}

/** Código con el que terminó una operación: OK, el Codigo de ErrorServicio o el faultcode. */
function resultado(err?: unknown): string {
  if (err === undefined) return "OK";
  const fault = (err as { Fault?: { faultcode?: string; detail?: { ErrorServicio?: { Codigo?: string } } } })?.Fault;
  return fault?.detail?.ErrorServicio?.Codigo ?? fault?.faultcode ?? "ERROR";
}

/**
 * Envuelve una operación para que exija el UsernameToken y deje una línea de log por
 * invocación (operación, resultado y duración; nunca los datos de la persona).
 * node-soap le pasa a cada operación (args, callback, headers): headers es el
 * soap:Header ya parseado. Sin credenciales configuradas la operación queda abierta
 * (desarrollo, ver seguridad.ts).
 */
function autenticada<A, R>(nombre: string, credenciales: Credenciales | null, op: (args: A) => R) {
  return async (args: A, _callback?: unknown, headers?: { Security?: unknown }): Promise<Awaited<R>> => {
    const inicio = Date.now();
    const log = (err?: unknown) =>
      console.log(`SOAP ${nombre}: ${resultado(err)} (${Date.now() - inicio} ms)`);
    try {
      if (credenciales && !tokenValido(headers?.Security, credenciales)) {
        console.warn("Pedido rechazado: falta el UsernameToken o las credenciales no son válidas");
        // DEBUG: loguea las credenciales recibidas en claro; sacar antes de producción
        const recibidas = credencialesRecibidas(headers?.Security);
        console.warn(`DEBUG credenciales recibidas: usuario=${JSON.stringify(recibidas.usuario)} clave=${JSON.stringify(recibidas.clave)}`);
        throw fallaCliente("NO_AUTORIZADO", "Credenciales WS-Security inválidas");
      }
      const r = await op(args);
      log();
      return r;
    } catch (err) {
      log(err);
      throw err;
    }
  };
}

/** Nombres de servicio y puerto: tienen que coincidir con los del WSDL. */
export function crearServicios(credenciales: Credenciales | null) {
  return {
    ServicioBasicoInformacion: {
      ServicioBasicoInformacionSoap: {
        ObtenerPersona: autenticada("ObtenerPersona", credenciales, async (args: { NroDocumento?: unknown }) => {
          const nro = normalizarCedula(String(args?.NroDocumento ?? ""));
          if (!esCedulaValida(nro)) {
            throw fallaCliente(
              "DOCUMENTO_INVALIDO",
              "La cédula debe tener entre 6 y 8 dígitos",
            );
          }
          let p: Persona | null;
          try {
            p = await Persona.findByPk(nro);
          } catch (err) {
            console.error("Error consultando la base", err);
            throw fallaServidor("Error interno");
          }
          if (!p) {
            // nunca se loguea la cédula completa: solo cuántos dígitos tenía
            console.log(`ObtenerPersona: no se conoce una cédula de ${nro.length} dígitos`);
            throw fallaCliente(
              "PERSONA_NO_ENCONTRADA",
              "No se encontró la persona",
            );
          }
          return {
            Persona: {
              NroDocumento: p.nroDocumento,
              PrimerNombre: p.primerNombre,
              ...(p.segundoNombre ? { SegundoNombre: p.segundoNombre } : {}),
              PrimerApellido: p.primerApellido,
              ...(p.segundoApellido ? { SegundoApellido: p.segundoApellido } : {}),
              FechaNacimiento: p.fechaNacimiento,
              ...(p.sexo ? { Sexo: p.sexo } : {}),
            },
          };
        }),

        ObtenerVersion: autenticada("ObtenerVersion", credenciales, () => ({ Version: VERSION })),
      },
    },
  };
}
