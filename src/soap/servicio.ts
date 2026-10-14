import { esCedulaValida, normalizarCedula } from "../cedula";
import { Persona } from "../models/Persona";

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

/** Nombres de servicio y puerto: tienen que coincidir con los del WSDL. */
export const servicios = {
  ServicioBasicoInformacion: {
    ServicioBasicoInformacionSoap: {
      async ObtenerPersona(args: { NroDocumento?: unknown }) {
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
      },

      ObtenerVersion() {
        return { Version: VERSION };
      },
    },
  },
};
