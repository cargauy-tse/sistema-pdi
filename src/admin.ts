import express, { type NextFunction, type Request, type Response, Router } from "express";
import { Persona } from "./models/Persona";
import { type DatosPersona, guardarPersona } from "./personas";
import { ControlFallas } from "./control";

/**
 * Rutas de apoyo para pruebas (no son parte del servicio SOAP).
 * Si ADMIN_TOKEN está definido hay que mandarlo en el header `x-admin-token`.
 * En producción (NODE_ENV=production) sin ADMIN_TOKEN no se exponen.
 */
export function adminHabilitado(): boolean {
  return !!process.env.ADMIN_TOKEN || process.env.NODE_ENV !== "production";
}

export function crearAdminRouter(control: ControlFallas): Router {
  const router = Router();
  router.use(express.json());

  router.use((req: Request, res: Response, next: NextFunction) => {
    const token = process.env.ADMIN_TOKEN;
    if (token && req.header("x-admin-token") !== token) {
      return res.status(401).json({ error: "Falta o es inválido el header x-admin-token" });
    }
    next();
  });

  router.get("/falla", (_req, res) => res.json(control.get()));

  router.put("/falla", (req, res) => {
    try {
      res.json(control.set(req.body?.modo, req.body?.retardoMs));
    } catch (e) {
      res.status(400).json({ error: (e as Error).message });
    }
  });

  router.get("/personas", async (_req, res) => {
    const personas = await Persona.findAll({ order: [["nroDocumento", "ASC"]] });
    res.json(personas);
  });

  router.post("/personas", async (req, res) => {
    try {
      const p = await guardarPersona(req.body as DatosPersona);
      res.status(201).json(p);
    } catch (e) {
      res.status(400).json({ error: (e as Error).message });
    }
  });

  router.delete("/personas/:nroDocumento", async (req, res) => {
    const borradas = await Persona.destroy({
      where: { nroDocumento: req.params.nroDocumento.replace(/\D/g, "") },
    });
    res.status(borradas ? 204 : 404).end();
  });

  return router;
}
