const pg = require("pg");
const { AppError } = require("../lib/errors");

function poolOptions(dbConfig) {
  const schema = dbConfig.schema || "public";
  if (!/^[a-z_][a-z0-9_]{0,62}$/.test(schema) || schema.startsWith("pg_") || schema === "information_schema") {
    throw new Error("Invalid DB_SCHEMA");
  }
  return {
    host: dbConfig.host, port: dbConfig.port, database: dbConfig.database,
    user: dbConfig.user, password: dbConfig.password,
    max: dbConfig.connectionLimit, connectionTimeoutMillis: dbConfig.connectTimeout,
    ssl: dbConfig.ssl || false,
    options: `-c search_path=${schema} -c timezone=UTC`,
  };
}

function openPool(options) {
  const pool = new pg.Pool(options);
  // pg removes disconnected idle clients. Handle the event without logging credentials.
  pool.on?.("error", error => console.error("[postgres] idle connection lost", error.code));
  return pool;
}

function createDatabase(dbConfig, gmConfig = {}) {
  const options = poolOptions(dbConfig);
  const pool = openPool(options);
  const gmPool = gmConfig.user && gmConfig.password
    ? openPool({ ...options, user: gmConfig.user, password: gmConfig.password, max: 2 })
    : null;

  async function transaction(source, fn) {
    if (!source) throw new AppError(503, "GM_NOT_CONFIGURED", "GM 删除账号未配置");
    const conn = await source.connect();
    let rollbackError;
    try {
      await conn.query("BEGIN");
      const result = await fn(conn);
      await conn.query("COMMIT");
      return result;
    } catch (error) {
      try {
        await conn.query("ROLLBACK");
      } catch (cause) {
        rollbackError = cause;
      }
      throw error;
    } finally {
      conn.release(rollbackError);
    }
  }

  return {
    pool,
    withTx: fn => transaction(pool, fn),
    withGmTx: fn => transaction(gmPool, fn),
    async ping() {
      await pool.query("SELECT 1");
      return true;
    },
    async close() {
      await Promise.all([pool.end(), gmPool?.end()]);
    },
  };
}

module.exports = { poolOptions, createDatabase };
