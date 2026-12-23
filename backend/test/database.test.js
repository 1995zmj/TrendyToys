const test = require("node:test");
const assert = require("node:assert/strict");
const pg = require("pg");
const { poolOptions, createDatabase } = require("../src/core/database");

test("PostgreSQL 连接限制在指定 schema，业务和 GM 各用独立的受限连接池", async t => {
  const opened = [], closed = [];
  t.mock.method(pg, "Pool", function (options) {
    opened.push(options);
    return { end: async () => closed.push(options.user) };
  });
  const ssl = { rejectUnauthorized: true, ca: "test" };
  const db = createDatabase({
    host: "localhost", database: "game", port: 5432, user: "game_app", password: "app",
    schema: "game_private", connectTimeout: 2500, connectionLimit: 4, ssl,
  }, { user: "game_gm", password: "gm" });
  assert.deepEqual(opened.map(p => [p.user, p.password, p.max]), [["game_app", "app", 4], ["game_gm", "gm", 2]]);
  for (const options of opened) {
    assert.equal(options.connectionTimeoutMillis, 2500);
    assert.deepEqual(options.ssl, ssl);
    assert.match(options.options, /search_path=game_private\b/);
    assert.match(options.options, /timezone=UTC\b/);
  }
  await db.close();
  assert.deepEqual(closed.sort(), ["game_app", "game_gm"]);
});

test("连接池拒绝系统 schema、额外路径及启动参数注入", () => {
  for (const schema of ["pg_catalog", "information_schema", "a,b", "game -c role=postgres", "a".repeat(64)]) {
    assert.throws(() => poolOptions({ schema }), /DB_SCHEMA/);
  }
});

test("回滚失败时保留原业务异常并丢弃连接，未配置 GM 不得借用业务连接", async t => {
  const failure = new Error("write failed");
  const rollbackFailure = new Error("rollback failed");
  const events = [];
  t.mock.method(pg, "Pool", function () {
    return {
      async connect() {
        events.push("connect");
        return {
          async query(sql) {
            events.push(sql);
            if (sql === "ROLLBACK") throw rollbackFailure;
          },
          release(error) { events.push(error); },
        };
      },
      async end() {},
    };
  });
  const db = createDatabase({});
  await assert.rejects(db.withGmTx(async () => {}), { code: "GM_NOT_CONFIGURED" });
  await assert.rejects(db.withTx(async () => { throw failure; }), error => error === failure);
  assert.deepEqual(events, ["connect", "BEGIN", "ROLLBACK", rollbackFailure]);
  await db.close();
});
