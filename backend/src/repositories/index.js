const defaultConfig = require("../config");
const { createMemoryRepository } = require("./memory");

async function createRepository(cfg = defaultConfig) {
  if (cfg.driver === "mysql") {
    const { createMysqlRepository } = require("./mysql");
    return createMysqlRepository(cfg.db);
  }
  if (cfg.driver === "memory") {
    return createMemoryRepository();
  }
  throw new Error(`Unsupported DB_DRIVER: ${cfg.driver}`);
}

module.exports = { createRepository };
