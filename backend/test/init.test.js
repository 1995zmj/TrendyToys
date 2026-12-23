const { test } = require("node:test");
const assert = require("node:assert/strict");
const fs = require("node:fs");
const { tmpdir } = require("node:os");
const { join } = require("node:path");
const { spawnSync } = require("node:child_process");
const { startLocalPg } = require("../scripts/start-local-pg");

const managed = {
  NODE_ENV: "development", DB_DRIVER: "postgres", LOCAL_PG_MANAGED: "true",
  DB_HOST: "127.0.0.1", LISTEN_HOST: "127.0.0.1",
};

test("本机 PostgreSQL 需主动启用，仅允许回环开发服务", () => {
  const deps = { run: () => assert.fail("不可启动 PostgreSQL") };
  startLocalPg({}, deps);
  startLocalPg({ ...managed, LOCAL_PG_MANAGED: "false" }, deps);
  for (const overrides of [
    { NODE_ENV: "production" }, { DB_DRIVER: "memory" }, { DB_HOST: "db.example.org" },
    { LISTEN_HOST: "0.0.0.0" }, { DB_PORT: "0" }, { DB_PORT: "65536" }, { DB_PORT: "5432 -h *" },
  ]) {
    assert.throws(() => startLocalPg({ ...managed, ...overrides }, deps), /LOCAL_PG_MANAGED|DB_PORT/);
  }
});

test("本机 PostgreSQL 冷启动等待就绪，再次启动复用同一数据目录", () => {
  let running = false;
  const calls = [];
  const deps = {
    run(ctl, args, options) {
      assert.match(ctl, /pg_ctl(?:\.exe)?$/);
      assert.equal(options.windowsHide, true);
      assert.equal(args[1], join(__dirname, "../.local/data"));
      calls.push(args.at(-1));
      if (args.at(-1) === "status") return { status: running ? 0 : 3 };
      assert.equal(args[args.indexOf("-o") + 1], "-h 127.0.0.1 -p 5544");
      assert.ok(args.includes("-w"));
      running = true;
      return { status: 0 };
    },
    read: () => "100\r\ndata\r\n0\r\n5544\r\n\r\n127.0.0.1\r\n",
  };
  startLocalPg({ ...managed, DB_PORT: "5544" }, deps);
  startLocalPg({ ...managed, DB_PORT: "5544" }, deps);
  assert.deepEqual(calls, ["status", "start", "status"]);
  assert.throws(() => startLocalPg(managed, deps), /监听地址或端口/);
  assert.throws(() => startLocalPg(managed, { run: () => ({ status: 4 }) }), /无法确认/);
  assert.throws(() => startLocalPg(managed, { run: () => ({ status: 3 }) }), /启动失败/);
});

test("本地初始化按需安装、生成独立密钥，重跑保留配置且不连接 PostgreSQL", t => {
  const root = fs.mkdtempSync(join(tmpdir(), "trendy backend "));
  t.after(() => fs.rmSync(root, { recursive: true, force: true, maxRetries: 3 }));
  const backend = join(root, "backend");
  for (const name of [".env.example", "scripts", "src", "database/001_init_postgres.sql"]) {
    fs.cpSync(join(__dirname, "..", name), join(backend, name), { recursive: true });
  }

  // 用离线替身记录 npm ci 次数。预检使用项目里的实际配置、配表和 SQL。
  const write = (file, value) => fs.writeFileSync(join(backend, file), value);
  const read = file => fs.readFileSync(join(backend, file), "utf8");
  write("package.json", JSON.stringify({ dependencies: { pg: "1.0.0" } }));
  write("package-lock.json", JSON.stringify({ packages: { "node_modules/pg": { version: "1.0.0" } } }));
  write("npm.js", `
    const fs = require("node:fs");
    if (process.argv[2] !== "ci" || !process.argv.includes("--ignore-scripts")) process.exit(1);
    fs.appendFileSync("installs", "1");
    fs.mkdirSync("node_modules/pg", { recursive: true });
    fs.writeFileSync("node_modules/pg/package.json", '{"version":"1.0.0"}');
    fs.writeFileSync("node_modules/pg/index.js", "exports.Pool = class { constructor() { process.exit(2) } }");
  `);
  const env = { ...process.env, npm_execpath: join(backend, "npm.js") };
  for (const key of Object.keys(env)) {
    if (/^(NODE_ENV$|PORT$|DB_|ADMIN_LOGIN_|GAME_JWT_SECRET$|TOKEN_TTL_SECONDS$)/i.test(key)) delete env[key];
  }
  function init(expectedStatus = 0) {
    const result = spawnSync(process.execPath, [join(backend, "scripts/init.js")], {
      cwd: root, env, encoding: "utf8", timeout: 15000, windowsHide: true,
    });
    assert.ifError(result.error);
    const output = result.stdout + result.stderr;
    assert.equal(result.status, expectedStatus, output);
    return output;
  }

  // 本地 --env-file 启动要求 Node.js 20.6+。
  const [major, minor] = process.versions.node.split(".").map(Number);
  if (major < 20 || (major === 20 && minor < 6)) {
    assert.match(init(1), /Node\.js 20\.6/);
    assert.ok(!fs.existsSync(join(backend, ".env")));
    assert.ok(!fs.existsSync(join(backend, "installs")));
    return;
  }

  const first = init();
  const config = read(".env");
  const secret = config.match(/^GAME_JWT_SECRET=([a-f0-9]{64})$/m)?.[1];
  assert.ok(secret && !first.includes(secret));
  assert.match(config, /^DB_DRIVER=postgres$/m);
  assert.match(config, /^DB_HOST=127\.0\.0\.1$/m);
  assert.match(config, /^DB_NAME=game_dev$/m);
  assert.match(config, /^DB_SCHEMA=game_private$/m);
  assert.match(config, /^DB_USER=game_app$/m);
  assert.match(config, /^LISTEN_HOST=127\.0\.0\.1$/m);
  assert.match(config, /^PORT=9000$/m);
  assert.ok(!fs.existsSync(join(backend, ".env.local-db")));
  fs.unlinkSync(join(backend, ".env"));
  init();
  assert.ok(!read(".env").includes(secret));

  const existing = "DB_DRIVER=postgres\nDB_HOST=localhost\nDB_USER=app\nDB_NAME=custom\nDB_PASSWORD=private-value\n";
  write(".env", existing);
  assert.ok(!init().includes("private-value"));
  assert.equal(read(".env"), existing);
  assert.equal(read("installs"), "1");
  write("node_modules/pg/package.json", '{"version":"0.1.0"}');
  init();
  assert.equal(read("installs"), "11");
  write(".env", existing + "PORT=99999\n");
  assert.match(init(1), /\[FAIL\] PORT/);
  assert.equal(read(".env"), existing + "PORT=99999\n");
  write(".env", existing + "DB_TRANSPORT=legacy-rpc\n");
  assert.match(init(1), /DB_TRANSPORT/);
  write(".env", existing + "DB_TRANSPORT=tcp\n");
  init();
});
