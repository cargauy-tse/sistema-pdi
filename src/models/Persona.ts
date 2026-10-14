import { DataTypes, Model, type Sequelize } from "sequelize";

export class Persona extends Model {
  declare nroDocumento: string; // solo dígitos
  declare primerNombre: string;
  declare segundoNombre: string | null;
  declare primerApellido: string;
  declare segundoApellido: string | null;
  declare fechaNacimiento: string; // YYYY-MM-DD
  declare sexo: "M" | "F" | null;
}

export function initPersona(sequelize: Sequelize) {
  Persona.init(
    {
      nroDocumento: { type: DataTypes.STRING(8), primaryKey: true },
      primerNombre: { type: DataTypes.STRING, allowNull: false },
      segundoNombre: { type: DataTypes.STRING, allowNull: true },
      primerApellido: { type: DataTypes.STRING, allowNull: false },
      segundoApellido: { type: DataTypes.STRING, allowNull: true },
      fechaNacimiento: { type: DataTypes.STRING(10), allowNull: false },
      sexo: { type: DataTypes.STRING(1), allowNull: true },
    },
    { sequelize, tableName: "personas", timestamps: false },
  );
}
