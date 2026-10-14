import { Sequelize } from "sequelize";

export function crearSequelize(storage = process.env.DB_PATH ?? "./pdi.db") {
  return new Sequelize({ dialect: "sqlite", storage, logging: false });
}
