import express from "express";
import fs from "node:fs";
import http from "node:http";
import path from "node:path";
import { listen as soapListen } from "soap";
import type { Sequelize } from "sequelize";
import { adminHabilitado, crearAdminRouter } from "./admin";
import { ControlFallas, type EstadoFalla } from "./control";
import { crearSequelize } from "./db";
import { initPersona } from "./models/Persona";
import { cargarDesdeDefinicion } from "./personas";
import type { Credenciales } from "./soap/seguridad";
import { crearServicios } from "./soap/servicio";

export const RUTA_SOAP = "/ServicioBasicoInformacion";
const WSDL = path.resolve(__dirname, "..", "wsdl", "ServicioBasicoInformacion.wsdl");

export type Opciones = {
  dbPath?: string;
  /** URL pública del endpoint SOAP; va en soap:address del WSDL. */
  publicUrl?: string;
  /** Personas iniciales, formato PDI_PERSONAS. */
  personas?: string;
  falla?: Partial<EstadoFalla>;
  /** Credenciales WS-Security que exige el servicio SOAP; null o ausente = sin autenticación. */
  credenciales?: Credenciales | null;
};

export type Nodo = {
  server: http.Server;
  sequelize: Sequelize;
  control: ControlFallas;
  cerrar: () => Promise<void>;
};

/** Arma el nodo (base, SOAP, rutas de apoyo) sin abrir el puerto: lo abre quien lo llama. */
export async function crearNodo(opts: Opciones = {}): Promise<Nodo> {
  const sequelize = crearSequelize(opts.dbPath);
  initPersona(sequelize);
  await sequelize.sync();
  const cargadas = await cargarDesdeDefinicion(opts.personas);
  if (cargadas) console.log(`PDI: ${cargadas} persona(s) cargada(s) desde PDI_PERSONAS`);

  const control = new ControlFallas(opts.falla);
  const app = express();
  app.disable("x-powered-by");

  app.get("/health", (_req, res) => res.json({ estado: "ok" }));
  if (adminHabilitado()) app.use("/admin", crearAdminRouter(control));

  // El control de fallas va antes de SOAP para poder demorar, romper o colgar los pedidos
  app.use(RUTA_SOAP, control.middleware);

  let wsdl = fs.readFileSync(WSDL, "utf8");
  if (opts.publicUrl) {
    wsdl = wsdl.replace(
      /(<soap:address location=")[^"]*(")/,
      `$1${opts.publicUrl}$2`,
    );
  }
  const server = http.createServer(app);
  await new Promise<void>((resolve, reject) => {
    soapListen(app as never, { path: RUTA_SOAP, services: crearServicios(opts.credenciales ?? null), xml: wsdl, callback: (err: unknown) => (err ? reject(err) : resolve()) } as never);
  });

  return {
    server,
    sequelize,
    control,
    cerrar: async () => {
      server.closeAllConnections();
      await new Promise<void>((r) => server.close(() => r()));
      await sequelize.close();
    },
  };
}
