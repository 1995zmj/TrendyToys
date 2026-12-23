process.env.NODE_ENV = "test";
process.env.DB_DRIVER = "memory";

const { test } = require("node:test");
const assert = require("node:assert/strict");
const { createHash, randomBytes } = require("node:crypto");
const { once } = require("node:events");
const config = require("../src/config");
const { createApp } = require("../src/index");
const { readAdminLogin } = require("../src/admin/credentials");
const { createMemoryRepository } = require("../src/repositories/memory");
const { signGameToken, verifyGameToken } = require("../src/lib/jwt");

const credentials = { username: "dev-admin", password: randomBytes(32).toString("hex") };
const digest = createHash("sha256").update(credentials.password).digest("hex");
const adminLogin = readAdminLogin({ ADMIN_LOGIN_USER: credentials.username, ADMIN_LOGIN_SHA256: digest });

async function setup(t, overrides = {}) {
  const repo = createMemoryRepository();
  const cfg = {
    ...config, isProduction: true, devLoginEnabled: false, serveAdminWeb: true,
    jwtSecret: randomBytes(32).toString("hex"), tokenTtlSeconds: 7200, adminLogin, ...overrides,
  };
  const server = createApp({ repo, cfg });
  server.listen(0, "127.0.0.1");
  await once(server, "listening");
  t.after(async () => {
    server.close();
    server.closeIdleConnections?.();
    await repo.close();
  });
  const request = async (path, body, token, headers = {}) => {
    const res = await fetch(`http://127.0.0.1:${server.address().port}` + path, {
      method: body ? "POST" : "GET",
      body: body ? JSON.stringify(body) : undefined,
      headers: { ...headers, "Content-Type": "application/json", ...(token && { Authorization: "Bearer " + token }) },
    });
    const text = await res.text();
    assert.ok(!text.includes(credentials.password) && !text.includes(digest));
    return { status: res.status, headers: res.headers, text, json: path.endsWith(".js") ? null : JSON.parse(text) };
  };
  return { req: request, repo, cfg };
}

test("管理员密码登录默认关闭，凭据缺失或摘要格式错误时启动报错", async t => {
  assert.equal(readAdminLogin({}), null);
  for (const env of [
    { ADMIN_LOGIN_SHA256: digest },
    { ADMIN_LOGIN_USER: "test-admin" },
    { ADMIN_LOGIN_USER: "test-admin", ADMIN_LOGIN_SHA256: "too-short" },
    { ADMIN_LOGIN_USER: "test admin", ADMIN_LOGIN_SHA256: digest },
  ]) assert.throws(() => readAdminLogin(env), /ADMIN_LOGIN_USER/);
  const { req } = await setup(t, { adminLogin: null });
  assert.equal((await req("/v1/auth/admin", credentials)).status, 404);
  assert.equal((await req("/v1/auth/dev", {})).status, 404);
});

test("服务端核对管理员，短期令牌与玩家身份隔离，停用立即生效", async t => {
  const { req, cfg, repo } = await setup(t);
  const login = await req("/v1/auth/admin", credentials);
  assert.equal(login.status, 200);
  assert.equal(login.headers.get("cache-control"), "no-store");
  const token = login.json.data.game_token;
  const claims = verifyGameToken(token, cfg.jwtSecret);
  assert.equal(claims.typ, "admin");
  assert.equal(claims.sub, credentials.username);
  assert.equal(claims.exp - claims.iat, 3600);
  const me = await req("/v1/admin/me", null, token);
  assert.equal(me.json.data.role, "owner");
  assert.equal((await req("/v1/inventory", null, token)).status, 401);
  const guest = await req("/v1/auth/guest", {});
  assert.equal((await req("/v1/admin/me", null, guest.json.data.game_token)).status, 403);
  const dev = signGameToken({ idp: "dev", sub: credentials.username, secret: cfg.jwtSecret, ttlSeconds: 60 });
  assert.equal((await req("/v1/admin/me", null, dev.token)).status, 401);
  const original = await repo.getAdminByAuthUid(credentials.username);
  repo.getAdminByAuthUid = async () => ({ ...original, enabled: false });
  assert.equal((await req("/v1/admin/me", null, token)).json.error.code, "ADMIN_DISABLED");
  assert.equal((await req("/v1/auth/admin", credentials)).status, 401);
  repo.getAdminByAuthUid = async () => null;
  assert.equal((await req("/v1/auth/admin", credentials)).status, 401);
});

test("登录失败不区分账号和密码，限制同一来源且忽略 X-Forwarded-For", async t => {
  const { req } = await setup(t);
  const login = (data, i) => req("/v1/auth/admin", data, null, { "X-Forwarded-For": "192.0.2." + i });
  const failures = await Promise.all([
    { ...credentials, username: "dev-viewer" }, { ...credentials, password: digest },
    { ...credentials, password: "" }, { ...credentials, password: {} }, {},
  ].map(login));
  for (const response of failures) {
    assert.equal(response.status, 401);
    assert.equal(response.json.error.message, failures[0].json.error.message);
  }
  const throttled = await login(credentials, 8);
  assert.equal(throttled.status, 429);
  assert.ok(Number(throttled.headers.get("retry-after")) > 0);
  assert.equal((await req("/v1/auth/admin", credentials, null, { "X-Real-IP": "192.0.2.123" })).status, 200);
});

test("由 Node 提供的后台配置只在允许的本地环境开启开发登录", async t => {
  for (const isProduction of [true, false]) {
    const { req } = await setup(t, { devLoginEnabled: true, isProduction });
    const cfg = await req("/admin/config.js");
    assert.equal(cfg.headers.get("cache-control"), "no-store");
    assert.equal(cfg.text, "window.ADMIN_CONFIG = " + JSON.stringify({ apiBase: "", devLogin: !isProduction }) + ";");
    assert.equal((await req("/v1/auth/dev", {})).status, isProduction ? 404 : 200);
  }
});
