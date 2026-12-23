process.env.NODE_ENV = "test";
process.env.DB_DRIVER = "memory";

const { test } = require("node:test");
const assert = require("node:assert/strict");
const { createApp } = require("../src/index");
const { setCorsHeaders } = require("../src/http");
const { createMemoryRepository } = require("../src/repositories/memory");

const dev = { nodeEnv: "development", jwtSecret: "preview-test-only", tokenTtlSeconds: 600 };

test("Creator 本机预览支持预检、游客登录和带令牌的请求，错误响应也保留跨域头", async t => {
  const repo = createMemoryRepository();
  const server = createApp({ repo, cfg: dev });
  await new Promise(resolve => server.listen(0, "127.0.0.1", resolve));
  t.after(async () => {
    await new Promise(resolve => server.close(resolve));
    await repo.close();
  });
  const base = "http://127.0.0.1:" + server.address().port;
  const origin = "http://localhost:7456";
  async function request(path, method, status, headers = {}) {
    const res = await fetch(base + path, {
      method, headers: { Origin: origin, ...headers }, body: method === "POST" ? "{}" : undefined,
    });
    assert.equal(res.status, status);
    assert.equal(res.headers.get("Access-Control-Allow-Origin"), origin);
    assert.equal(res.headers.get("Vary"), "Origin");
    return res;
  }
  const preflight = await request("/v1/auth/guest", "OPTIONS", 204, {
    "Access-Control-Request-Method": "POST",
    "Access-Control-Request-Headers": "content-type, authorization",
  });
  assert.equal(preflight.headers.get("Access-Control-Allow-Headers"), "Content-Type, Authorization");
  assert.equal(preflight.headers.get("Access-Control-Allow-Methods"), "GET, POST, OPTIONS");
  const login = await request("/v1/auth/guest", "POST", 200, { "Content-Type": "application/json" });
  const { data } = await login.json();
  const inventory = await request("/v1/inventory", "GET", 200, { Authorization: "Bearer " + data.game_token });
  assert.deepEqual((await inventory.json()).data.inventory, data.player.inventory);
  const failure = await request("/v1/inventory", "GET", 401);
  assert.equal((await failure.json()).error.code, "UNAUTHENTICATED");
  const denied = await fetch(base + "/v1/auth/guest", { method: "OPTIONS", headers: { Origin: "https://example.com" } });
  assert.equal(denied.headers.get("Access-Control-Allow-Origin"), null);
  assert.equal(denied.headers.get("Vary"), "Origin");
});

function allowedOrigin(origin, remoteAddress = "127.0.0.1", cfg = dev) {
  const req = { headers: { origin, "x-forwarded-for": "127.0.0.1" }, socket: { remoteAddress } };
  const headers = new Map();
  setCorsHeaders(req, { setHeader: (name, value) => headers.set(name, value) }, cfg);
  return headers.get("Access-Control-Allow-Origin");
}

test("自动允许跨域仅限开发环境的回环连接和严格的本机 HTTP(S) 来源", () => {
  for (const origin of ["http://127.0.0.1:7457", "https://localhost", "http://[::1]:8080"]) {
    for (const address of ["127.0.0.1", "::1", "::ffff:127.0.0.1"]) {
      assert.equal(allowedOrigin(origin, address), origin);
    }
    assert.equal(allowedOrigin(origin, "192.0.2.1"), undefined);
    assert.equal(allowedOrigin(origin, "127.0.0.1", { nodeEnv: "production" }), undefined);
    assert.equal(allowedOrigin(origin, "127.0.0.1", { nodeEnv: "test" }), undefined);
  }
  for (const origin of [undefined, "null", "file://localhost", "https://localhost.example.com",
    "http://127.0.0.1@example.com", "http://localhost:65536", "http://localhost:8080/path", "http://192.0.2.1"]) {
    assert.equal(allowedOrigin(origin), undefined);
  }
});

test("线上服务只对显式允许的站点提供跨域访问", () => {
  const origin = "https://admin.example.com";
  const cfg = { nodeEnv: "production", isProduction: true };
  assert.equal(allowedOrigin(origin, "192.0.2.1", cfg), undefined);
  assert.equal(allowedOrigin(origin, "192.0.2.1", { ...cfg, corsOrigin: origin }), origin);
});

test("直接提供 HTTP 服务时显式 CORS_ORIGIN 优先，不会因开发预览而扩大允许范围", () => {
  const corsOrigin = "https://admin.example.com";
  for (const nodeEnv of ["development", "production"]) {
    const cfg = { nodeEnv, corsOrigin };
    assert.equal(allowedOrigin("http://localhost:7456", "127.0.0.1", cfg), corsOrigin);
    assert.equal(allowedOrigin(corsOrigin, "192.0.2.1", cfg), corsOrigin);
  }
});
