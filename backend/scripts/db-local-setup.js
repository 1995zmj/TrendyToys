const fs = require("fs");
const path = require("path");
const mysql2 = require("mysql2");
const mysql = require("mysql2/promise");

const root = path.resolve(__dirname, "..");

const DB_NAME_RE = /^[A-Za-z0-9_]+$/;
const APP_USER_RE = /^[A-Za-z0-9_]+$/;
const ALLOWED_PRIVILEGES = new Set(["SELECT", "INSERT", "UPDATE"]);

function readEnv(name, fallback = "") {
  return process.env[name] !== undefined ? process.env[name] : fallback;
}

function resolvePath(value, fallback) {
  const target = value || fallback;
  return path.isAbsolute(target) ? target : path.resolve(root, target);
}

function splitList(value) {
  return String(value || "")
    .split(",")
    .map((item) => item.trim())
    .filter(Boolean);
}

function quote(value) {
  return mysql2.escape(value);
}

function quoteId(value) {
  return mysql2.escapeId(value);
}

function loadGrants(filePath) {
  const raw = fs.readFileSync(filePath, "utf8");
  const parsed = JSON.parse(raw);
  const grants = [];
  for (const [table, privileges] of Object.entries(parsed)) {
    if (!DB_NAME_RE.test(table)) {
      throw new Error(`Invalid table name in grants file: ${table}`);
    }
    const parts = String(privileges)
      .split(",")
      .map((item) => item.trim().toUpperCase())
      .filter(Boolean);
    if (!parts.length) {
      throw new Error(`Empty privileges for table: ${table}`);
    }
    for (const privilege of parts) {
      if (!ALLOWED_PRIVILEGES.has(privilege)) {
        throw new Error(
          `Privilege "${privilege}" is not allowed. Use only SELECT, INSERT, UPDATE.`
        );
      }
    }
    grants.push({ table, privileges: parts.join(", ") });
  }
  return grants;
}

async function main() {
  if (process.env.NODE_ENV === "production") {
    throw new Error("db-local-setup must not run with NODE_ENV=production");
  }

  const config = {
    host: readEnv("LOCAL_DB_HOST", "127.0.0.1"),
    port: Number(readEnv("LOCAL_DB_PORT", "3306")),
    rootUser: readEnv("LOCAL_DB_ROOT_USER", "root"),
    rootPassword: readEnv("LOCAL_DB_ROOT_PASSWORD", ""),
    database: readEnv("LOCAL_DB_NAME", "game_dev"),
    appUser: readEnv("LOCAL_APP_USER", "game_app"),
    appPassword: readEnv("LOCAL_APP_PASSWORD", ""),
    schemaFile: resolvePath(
      readEnv("LOCAL_SCHEMA_FILE"),
      "database/001_init_mysql.sql"
    ),
    grantsFile: resolvePath(
      readEnv("LOCAL_GRANTS_FILE"),
      "database/local/grants.json"
    ),
    seeds: splitList(
      readEnv(
        "LOCAL_SEEDS",
        "database/seeds/001_dev_admin.sql,database/seeds/002_test_players.sql,database/seeds/003_player_resources.sql"
      )
    ).map((item) => resolvePath(item)),
  };

  if (!DB_NAME_RE.test(config.database)) {
    throw new Error("LOCAL_DB_NAME must contain only letters, digits, underscore");
  }
  if (!APP_USER_RE.test(config.appUser)) {
    throw new Error("LOCAL_APP_USER must contain only letters, digits, underscore");
  }
  if (!config.appPassword) {
    throw new Error("LOCAL_APP_PASSWORD is required");
  }
  if (!fs.existsSync(config.schemaFile)) {
    throw new Error(`Schema file not found: ${config.schemaFile}`);
  }
  if (!fs.existsSync(config.grantsFile)) {
    throw new Error(`Grants file not found: ${config.grantsFile}`);
  }

  const grants = loadGrants(config.grantsFile);
  const schemaSql = fs.readFileSync(config.schemaFile, "utf8");

  console.log(`[db-local] connecting to ${config.host}:${config.port} as ${config.rootUser}`);
  const conn = await mysql.createConnection({
    host: config.host,
    port: config.port,
    user: config.rootUser,
    password: config.rootPassword,
    multipleStatements: true,
    timezone: "Z",
    charset: "utf8mb4",
  });

  try {
    console.log(`[db-local] creating database ${config.database}`);
    await conn.query(
      `CREATE DATABASE IF NOT EXISTS ${quoteId(config.database)} ` +
        `CHARACTER SET utf8mb4 COLLATE utf8mb4_0900_ai_ci`
    );
    await conn.query(`USE ${quoteId(config.database)}`);

    console.log(`[db-local] applying schema: ${path.relative(root, config.schemaFile)}`);
    await conn.query(schemaSql);

    console.log(`[db-local] creating app user ${config.appUser}@'%'`);
    await conn.query(
      `CREATE USER IF NOT EXISTS ${quote(config.appUser)}@'%' ` +
        `IDENTIFIED BY ${quote(config.appPassword)}`
    );
    // Keep the local password deterministic even if the user already exists.
    await conn.query(
      `ALTER USER ${quote(config.appUser)}@'%' IDENTIFIED BY ${quote(
        config.appPassword
      )}`
    );

    console.log(`[db-local] granting least-privilege access`);
    for (const grant of grants) {
      await conn.query(
        `GRANT ${grant.privileges} ON ${quoteId(config.database)}.${quoteId(
          grant.table
        )} TO ${quote(config.appUser)}@'%'`
      );
    }

    for (const seedFile of config.seeds) {
      if (!fs.existsSync(seedFile)) {
        console.warn(`[db-local] seed not found, skipped: ${seedFile}`);
        continue;
      }
      console.log(`[db-local] applying seed: ${path.relative(root, seedFile)}`);
      await conn.query(fs.readFileSync(seedFile, "utf8"));
    }

    const expectedTables = grants.map((grant) => grant.table);
    const [rows] = await conn.query(
      `SELECT TABLE_NAME, ENGINE
         FROM information_schema.TABLES
        WHERE TABLE_SCHEMA = ?
          AND TABLE_NAME IN (?)`,
      [config.database, expectedTables]
    );
    const found = new Set(rows.map((row) => row.TABLE_NAME));
    const missing = expectedTables.filter((table) => !found.has(table));
    if (missing.length) {
      throw new Error(`Missing tables after setup: ${missing.join(", ")}`);
    }

    console.log(
      `[db-local] done. ${rows.length} tables ready in ${config.database}.`
    );
    console.log(
      `[db-local] app user: ${config.appUser}@'%' (SELECT/INSERT/UPDATE only, no DELETE)`
    );
  } finally {
    await conn.end();
  }
}

main().catch((err) => {
  console.error(`[db-local] failed: ${err.message}`);
  process.exitCode = 1;
});
