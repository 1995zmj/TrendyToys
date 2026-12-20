const mysql = require("mysql2/promise");
const { AppError } = require("../lib/errors");

// IDs and request keys use ascii_bin. A utf8mb4 connection parameter must be
// converted before comparison or MySQL raises "Illegal mix of collations".
const ASCII = "CONVERT(? USING ascii) COLLATE ascii_bin";

function parseJson(value) {
  if (value === null || value === undefined) return null;
  if (typeof value === "object") return value;
  try {
    return JSON.parse(value);
  } catch {
    return null;
  }
}

function createDatabase(dbConfig, gmConfig) {
  const options = {
    host: dbConfig.host, port: dbConfig.port, database: dbConfig.database,
    user: dbConfig.user, password: dbConfig.password,
    connectionLimit: dbConfig.connectionLimit, connectTimeout: dbConfig.connectTimeout,
    waitForConnections: true, timezone: "Z", charset: "utf8mb4",
    supportBigNumbers: true, multipleStatements: false,
  };
  const pool = mysql.createPool(options);
  const gmPool = gmConfig.user && gmConfig.password
    ? mysql.createPool({ ...options, user: gmConfig.user, password: gmConfig.password, connectionLimit: 2 })
    : null;

  async function transaction(source, fn) {
    if (!source) throw new AppError(503, "GM_NOT_CONFIGURED", "GM 删除账号未配置");
    const conn = await source.getConnection();
    let reusable = true;
    try {
      await conn.query("SET SESSION TRANSACTION ISOLATION LEVEL READ COMMITTED");
      await conn.beginTransaction();
      const result = await fn(conn);
      await conn.commit();
      return result;
    } catch (err) {
      try {
        await conn.rollback();
      } catch {
        reusable = false;
        conn.destroy();
      }
      throw err;
    } finally {
      if (reusable) conn.release();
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
      await pool.end();
      if (gmPool) await gmPool.end();
    },
  };
}

module.exports = { ASCII, parseJson, createDatabase };
