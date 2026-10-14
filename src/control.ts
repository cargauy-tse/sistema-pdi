import type { NextFunction, Request, Response } from "express";

/**
 * Control de fallas para las pruebas de resiliencia del núcleo ("la PDI no responde"):
 * se cambia en caliente con PUT /admin/falla, sin reiniciar el nodo.
 *   normal   responde bien
 *   lento    responde bien pero después de `retardoMs`
 *   error    responde 500 con un SOAP Fault de tipo Server
 *   colgado  recibe el pedido y nunca contesta (el cliente tiene que cortar por timeout)
 * Solo afecta a los pedidos SOAP (POST); el WSDL y /health siguen respondiendo.
 */
export type Modo = "normal" | "lento" | "error" | "colgado";
const MODOS: Modo[] = ["normal", "lento", "error", "colgado"];

export type EstadoFalla = { modo: Modo; retardoMs: number };

export class ControlFallas {
  private estado: EstadoFalla;

  constructor(inicial?: Partial<EstadoFalla>) {
    this.estado = { modo: "normal", retardoMs: 5000, ...inicial };
    if (!MODOS.includes(this.estado.modo)) this.estado.modo = "normal";
  }

  get(): EstadoFalla {
    return { ...this.estado };
  }

  /** Lanza Error si el modo o el retardo no son válidos. */
  set(modo: unknown, retardoMs?: unknown): EstadoFalla {
    if (typeof modo !== "string" || !MODOS.includes(modo as Modo)) {
      throw new Error(`modo debe ser uno de: ${MODOS.join(", ")}`);
    }
    let retardo = this.estado.retardoMs;
    if (retardoMs !== undefined) {
      if (!Number.isInteger(retardoMs) || (retardoMs as number) < 0 || (retardoMs as number) > 120000) {
        throw new Error("retardoMs debe ser un entero entre 0 y 120000");
      }
      retardo = retardoMs as number;
    }
    this.estado = { modo: modo as Modo, retardoMs: retardo };
    return this.get();
  }

  middleware = (req: Request, res: Response, next: NextFunction) => {
    if (req.method !== "POST") return next();
    const { modo, retardoMs } = this.estado;
    if (modo === "normal") return next();
    if (modo === "lento") {
      setTimeout(next, retardoMs);
      return;
    }
    if (modo === "error") {
      res
        .status(500)
        .type("text/xml; charset=utf-8")
        .send(
          `<?xml version="1.0" encoding="UTF-8"?>` +
            `<soap:Envelope xmlns:soap="http://schemas.xmlsoap.org/soap/envelope/"><soap:Body><soap:Fault>` +
            `<faultcode>soap:Server</faultcode><faultstring>Servicio no disponible (falla simulada)</faultstring>` +
            `</soap:Fault></soap:Body></soap:Envelope>`,
        );
      return;
    }
    // colgado: no se responde nunca; se libera el socket si el cliente se va
    req.on("close", () => res.destroy());
  };
}
