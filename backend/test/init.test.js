const { test } = require("node:test");
const assert = require("node:assert/strict");
const fs = require("node:fs");
const { tmpdir } = require("node:os");
const { join } = require("node:path");
const { spawnSync } = require("node:child_process");

test("本地初始化按需安装、生成独立密钥，重跑保留配置且不连接 MySQL", t => {
  const root = fs.mkdtempSync(join(tmpdir(), "trendy backend "));
  t.after(() => fs.rmSync(root, { recursive: true, force: true, maxRetries: 3 }));
  const backend = join(root, "backend");
  for (const name of [".env.example", "scripts", "src", "database/001_init_mysql.sql"]) {
    fs.cpSync(join(__dirname, "..", name), join(backend, name), { recursive: true });
  }

  // 用离线替身记录 npm ci 次数。预检使用项目里的实际配置、配表和 SQL。
  const write = (file, value) => fs.writeFileSync(join(backend, file), value);
  const read = file => fs.readFileSync(join(backend, file), "utf8");
  write("package.json", JSON.stringify({ dependencies: { mysql2: "1.0.0" } }));
  write("package-lock.json", JSON.stringify({ packages: { "node_modules/mysql2": { version: "1.0.0" } } }));
  write("npm.js", `
    const fs = require("node:fs");
    if (process.argv[2] !== "ci" || !process.argv.includes("--ignore-scripts")) process.exit(1);
    fs.appendFileSync("installs", "1");
    fs.mkdirSync("node_modules/mysql2", { recursive: true });
    fs.writeFileSync("node_modules/mysql2/package.json", '{"version":"1.0.0"}');
    fs.writeFileSync("node_modules/mysql2/promise.js", "exports.createConnection = () => process.exit(2)");
  `);
  const env = { ...process.env, npm_execpath: join(backend, "npm.js") };
  for (const key of Object.keys(env)) {
    if (/^(NODE_ENV$|PORT$|DB_|GAME_JWT_SECRET$|TOKEN_TTL_SECONDS$)/i.test(key)) delete env[key];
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

  // 云函数仍可使用 Node.js 18，只有本地 --env-file 启动要求 20.6+。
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
  assert.match(config, /^DB_DRIVER=memory$/m);
  assert.match(config, /^LISTEN_HOST=127\.0\.0\.1$/m);
  assert.match(config, /^PORT=9000$/m);
  assert.ok(!fs.existsSync(join(backend, ".env.local-db")));
  fs.unlinkSync(join(backend, ".env"));
  init();
  assert.ok(!read(".env").includes(secret));

  const existing = "DB_DRIVER=mysql\nDB_HOST=localhost\nDB_USER=app\nDB_NAME=custom\nDB_PASSWORD=private-value\n";
  write(".env", existing);
  assert.ok(!init().includes("private-value"));
  assert.equal(read(".env"), existing);
  assert.equal(read("installs"), "1");
  write("node_modules/mysql2/package.json", '{"version":"0.1.0"}');
  init();
  assert.equal(read("installs"), "11");
  write(".env", existing + "PORT=99999\n");
  assert.match(init(1), /\[FAIL\] PORT/);
  assert.equal(read(".env"), existing + "PORT=99999\n");
});
