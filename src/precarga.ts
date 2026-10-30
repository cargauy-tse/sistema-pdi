import { crearSequelize } from "./db";
import { initPersona } from "./models/Persona";
import { cargarDesdeDefinicion } from "./personas";

/**
 * Precarga personas en la base al construir la imagen Docker.
 * Uso: node dist/precarga.js 'cedula;nombre;apellido;aaaa-mm-dd|...'
 */
async function main() {
  const sequelize = crearSequelize();
  initPersona(sequelize);
  await sequelize.sync();
  const cargadas = await cargarDesdeDefinicion(process.argv[2]);
  console.log(`Precarga OK: ${cargadas} persona(s)`);
  await sequelize.close();
}

main().catch((err) => {
  console.error(err);
  process.exit(1);
});
