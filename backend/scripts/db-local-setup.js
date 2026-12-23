#!/usr/bin/env node
const fs = require("node:fs");
const path = require("node:path");
const { Client, escapeIdentifier, escapeLiteral } = require("pg");

const root = path.resolve(__dirname, "..");
const defaultSeeds = [
  "database/seeds/001_dev_admin.sql",
  "database/seeds/002_test_players.sql",
  "database/seeds/003_player_resources.sql",
];

function localSettings(env) {
  if (env.NODE_ENV === "production") throw new Error("db:local 禁止在生产环境运行");
  const host = env.LOCAL_DB_HOST || "127.0.0.1";
  if (!["127.0.0.1", "::1", "localhost"].includes(host)) throw new Error("LOCAL_DB_HOST 仅允许本机回环地址");
  const port = Number(env.LOCAL_DB_PORT || 5432);
  if (!Number.isInteger(port) || port < 1 || port > 65535) throw new Error("LOCAL_DB_PORT 无效");
  const database = env.LOCAL_DB_NAME || "game_dev";
  const schema = env.LOCAL_DB_SCHEMA || "public";
  const user = env.LOCAL_DB_ROOT_USER || "postgres";
  const appUser = env.LOCAL_APP_USER || "game_app";
  for (const name of [database, schema, appUser]) {
    if (!/^[a-z_][a-z0-9_]{0,62}$/.test(name) || name.startsWith("pg_")) {
      throw new Error("数据库、schema 和应用角色名仅支持小写字母、数字、下划线，不允许系统名称");
    }
  }
  if (["postgres", "template0", "template1"].includes(database) || schema === "information_schema" ||
      [user, "postgres", "public", "anon", "authenticated", "game_gm"].includes(appUser)) {
    throw new Error("请使用独立的开发数据库、schema 和业务角色");
  }
  if (!env.LOCAL_APP_PASSWORD || env.LOCAL_APP_PASSWORD.includes("\0")) throw new Error("请设置 LOCAL_APP_PASSWORD");
  const gmPassword = env.LOCAL_GM_PASSWORD || "";
  if (gmPassword && (gmPassword.includes("\0") || gmPassword === env.LOCAL_APP_PASSWORD ||
      gmPassword === env.LOCAL_DB_ROOT_PASSWORD || user === "game_gm")) {
    throw new Error("请为 game_gm 设置独立的 LOCAL_GM_PASSWORD");
  }

  return {
    admin: { host, port, user, password: env.LOCAL_DB_ROOT_PASSWORD || "", database: "postgres",
      connectionTimeoutMillis: 5000, options: "-c timezone=UTC -c search_path=pg_catalog" },
    database, schema, appUser, appPassword: env.LOCAL_APP_PASSWORD, gmPassword,
    schemaFile: env.LOCAL_SCHEMA_FILE || "database/001_init_postgres.sql",
    grantsFile: env.LOCAL_GRANTS_FILE || "database/bootstrap/002_grant_app.sql",
    seeds: env.LOCAL_SEEDS === undefined ? defaultSeeds : env.LOCAL_SEEDS.split(",").map(s => s.trim()).filter(Boolean),
  };
}

async function connected(options, run) {
  const conn = new Client(options);
  try {
    await conn.connect();
    return await run(conn);
  } finally {
    await conn.end();
  }
}

async function main() {
  const config = localSettings(process.env);
  const { admin, database, schema, appUser, appPassword } = config;
  const read = file => fs.readFileSync(path.resolve(root, file), "utf8");
  const ddl = read(config.schemaFile);
  const tables = [...ddl.matchAll(/CREATE TABLE IF NOT EXISTS (\w+)\s*\(/gi)].map(match => match[1]);
  if (!tables.length) throw new Error("建表脚本中未找到表定义");
  // Reuse the same reviewed grants and policies as production with the chosen local login.
  const grants = read(config.grantsFile).replace(/\bgame_app\b/g, escapeIdentifier(appUser));
  const seeds = config.seeds.map(read);
  const logins = [{ user: appUser, password: appPassword }];
  const gmGrants = config.gmPassword && read("database/bootstrap/003_grant_gm.sql");
  if (gmGrants) logins.push({ user: "game_gm", password: config.gmPassword });
  const created = await connected(admin, async conn => {
    const existing = await conn.query("SELECT 1 FROM pg_database WHERE datname = $1", [database]);
    if (existing.rowCount) return false;
    // CREATE DATABASE cannot be part of the schema transaction.
    await conn.query(`CREATE DATABASE ${escapeIdentifier(database)} ENCODING 'UTF8' TEMPLATE template0`);
    return true;
  });

  await connected({ ...admin, database }, async conn => {
    await conn.query("BEGIN");
    try {
      for (const { user, password } of logins) {
        const { rows: [role] } = await conn.query(
          `SELECT r.rolcanlogin AND NOT (r.rolsuper OR r.rolcreatedb OR r.rolcreaterole OR r.rolbypassrls
             OR r.rolreplication OR EXISTS (SELECT 1 FROM pg_auth_members WHERE member = r.oid)) AS usable
           FROM pg_roles r WHERE r.rolname = $1`, [user]);
        if (!role) {
          await conn.query(`CREATE ROLE ${escapeIdentifier(user)} LOGIN PASSWORD ${escapeLiteral(password)}`);
        } else {
          if (!role.usable) throw new Error("请使用无额外权限的独立应用角色");
          // Login roles are cluster-wide. Do not change the password of an existing role.
          await connected({ ...admin, database, user, password }, client => client.query("SELECT 1"));
        }
      }
      if (created) await conn.query("REVOKE CREATE ON SCHEMA public FROM PUBLIC");
      await conn.query(`CREATE SCHEMA IF NOT EXISTS ${escapeIdentifier(schema)}`);
      await conn.query(`SET LOCAL search_path TO ${escapeIdentifier(schema)}`);
      await conn.query(ddl);
      await conn.query(grants);
      if (gmGrants) await conn.query(gmGrants);
      for (const seed of seeds) await conn.query(seed);
      const { rows } = await conn.query(
        `SELECT relname FROM pg_class WHERE relnamespace = current_schema()::regnamespace
           AND relkind = 'r' AND relname = ANY($1::text[]) AND relrowsecurity
           AND has_table_privilege($2, oid, 'SELECT') AND NOT has_table_privilege($2, oid, 'DELETE,TRUNCATE')`,
        [tables, appUser]);
      if (rows.length !== tables.length) throw new Error("请核对表、行级安全和应用权限");
      await conn.query("COMMIT");
    } catch (error) {
      await conn.query("ROLLBACK");
      throw error;
    }
  });
  console.log(`[db-local] PostgreSQL 初始化完成，${tables.length} 张表，${seeds.length} 份种子。请使用业务账号运行 check:setup。`);
}

if (require.main === module) main().catch(error => {
  // Avoid logging provider messages, connection details or a failed CREATE ROLE statement.
  const detail = /^[A-Z0-9_]{1,32}$/.test(error.code || "") ? error.code :
    /^(db:local |LOCAL_DB_|请|数据库、|建表脚本)/.test(error.message) ? error.message : "请检查本地连接、账号和 SQL 文件";
  console.error(`[db-local] 初始化失败，${detail}`);
  process.exitCode = 1;
});

module.exports = { localSettings };
