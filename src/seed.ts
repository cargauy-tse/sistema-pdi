import { crearSequelize } from "./db";
import { initPersona } from "./models/Persona";
import { type DatosPersona, guardarPersona } from "./personas";

/**
 * Personas de ejemplo. Las cédulas son inventadas (con dígito verificador válido).
 * Una es menor de edad, para probar el rechazo del alta en el núcleo.
 */
const personas: DatosPersona[] = [
  { nroDocumento: "12345672", primerNombre: "Juan", segundoNombre: "Pablo", primerApellido: "Pérez", segundoApellido: "Gómez", fechaNacimiento: "1985-03-14", sexo: "M" },
  { nroDocumento: "23456783", primerNombre: "María", primerApellido: "Rodríguez", segundoApellido: "Silva", fechaNacimiento: "1990-07-02", sexo: "F" },
  { nroDocumento: "34567894", primerNombre: "Carlos", segundoNombre: "Andrés", primerApellido: "Fernández", fechaNacimiento: "1978-11-25", sexo: "M" },
  { nroDocumento: "45678905", primerNombre: "Lucía", primerApellido: "Martínez", segundoApellido: "Cabrera", fechaNacimiento: "1995-01-30", sexo: "F" },
  { nroDocumento: "56789016", primerNombre: "Tomás", primerApellido: "Acosta", fechaNacimiento: "2015-06-09", sexo: "M" },
];

async function main() {
  const sequelize = crearSequelize();
  initPersona(sequelize);
  await sequelize.sync();
  for (const p of personas) await guardarPersona(p);
  console.log(`Seed OK: ${personas.length} personas`);
  await sequelize.close();
}

main().catch((err) => {
  console.error(err);
  process.exit(1);
});
