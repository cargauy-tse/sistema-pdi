import { crearNodo } from "./app";

const PORT = Number(process.env.PORT ?? 3000);

async function main() {
  const nodo = await crearNodo({
    dbPath: process.env.DB_PATH,
    publicUrl: process.env.PUBLIC_URL,
    personas: process.env.PDI_PERSONAS,
    falla: {
      modo: process.env.PDI_MODO as never,
      retardoMs: process.env.PDI_RETARDO_MS ? Number(process.env.PDI_RETARDO_MS) : undefined,
    },
  });
  nodo.server.listen(PORT, () =>
    console.log(`PDI (Servicio Básico de Información) escuchando en puerto ${PORT}`),
  );
}

main().catch((err) => {
  console.error("No se pudo iniciar el nodo PDI", err);
  process.exit(1);
});
