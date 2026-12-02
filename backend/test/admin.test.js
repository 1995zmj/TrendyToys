process.env.NODE_ENV = "test";
process.env.DB_DRIVER = "memory";
process.env.DEV_LOGIN_ENABLED = "true";
process.env.GAME_JWT_SECRET = "test-only-secret";
process.env.SERVE_ADMIN_WEB = "false";

const { test, before, after } = require("node:test");
const assert = require("node:assert/strict");
const config = require("../src/config");
const { createApp } = require("../src/index");
const { createMemoryRepository } = require("../src/repositories/memory");

let server;
let base;
let repo;

before(async () => {
  repo = createMemoryRepository();
  server = createApp({ repo, cfg: config });
  await new Promise((resolve) => server.listen(0, "127.0.0.1", resolve));
  base = `http://127.0.0.1:${server.address().port}`;
});

after(async () => {
  await new Promise((resolve) => server.close(resolve));
  await repo.close();
});

async function request(path, { method = "GET", token, body } = {}) {
  const headers = {};
  if (body !== undefined) headers["Content-Type"] = "application/json";
  if (token) headers.Authorization = `Bearer ${token}`;
  const res = await fetch(`${base}${path}`, {
    method,
    headers,
    body: body === undefined ? undefined : JSON.stringify(body),
  });
  let json = null;
  try {
    json = await res.json();
  } catch {
    json = null;
  }
  return { res, json };
}

test("admin API flow", async (t) => {
  let token = "";
  let grantResult = null;

  await t.test("dev login issues a token", async () => {
    const { res, json } = await request("/v1/auth/dev", {
      method: "POST",
      body: { subject: "dev-admin" },
    });
    assert.equal(res.status, 200);
    assert.equal(json.ok, true);
    assert.ok(json.data.game_token);
    token = json.data.game_token;
  });

  await t.test("unauthenticated admin request is rejected", async () => {
    const { res, json } = await request("/v1/admin/me");
    assert.equal(res.status, 401);
    assert.equal(json.error.code, "UNAUTHENTICATED");
  });

  await t.test("admin me returns role and limits", async () => {
    const { res, json } = await request("/v1/admin/me", { token });
    assert.equal(res.status, 200);
    assert.equal(json.data.role, "owner");
    assert.equal(json.data.per_grant_limit, 10000);
    assert.equal(json.data.daily_grant_limit, 100000);
  });

  await t.test("player search and detail work", async () => {
    const search = await request(
      `/v1/admin/players?q=${encodeURIComponent("测试")}`,
      { token }
    );
    assert.equal(search.res.status, 200);
    assert.equal(search.json.data.items.length, 3);

    const detail = await request(
      "/v1/admin/players/11111111-1111-4111-8111-111111111111",
      { token }
    );
    assert.equal(detail.res.status, 200);
    assert.equal(detail.json.data.balance, 100);
    assert.equal(detail.json.data.recent_ledger.length, 0);
  });

  await t.test("grant increases balance and is idempotent", async () => {
    const payload = {
      request_key: "test-grant-1",
      player_id: "11111111-1111-4111-8111-111111111111",
      points: 50,
      reason: "测试发放",
    };

    const first = await request("/v1/admin/grants", {
      method: "POST",
      token,
      body: payload,
    });
    assert.equal(first.res.status, 200);
    assert.equal(first.json.data.balance_after, 150);
    assert.equal(first.json.data.admin_daily_granted, 50);
    grantResult = first.json.data;

    const second = await request("/v1/admin/grants", {
      method: "POST",
      token,
      body: payload,
    });
    assert.equal(second.res.status, 200);
    assert.equal(second.json.data.operation_id, grantResult.operation_id);

    const detail = await request(
      "/v1/admin/players/11111111-1111-4111-8111-111111111111",
      { token }
    );
    assert.equal(detail.json.data.balance, 150);
    assert.equal(detail.json.data.recent_ledger.length, 1);
    assert.equal(detail.json.data.recent_operations.length, 1);
  });

  await t.test("same request key with different payload is rejected", async () => {
    const { res, json } = await request("/v1/admin/grants", {
      method: "POST",
      token,
      body: {
        request_key: "test-grant-1",
        player_id: "11111111-1111-4111-8111-111111111111",
        points: 60,
        reason: "测试发放",
      },
    });
    assert.equal(res.status, 409);
    assert.equal(json.error.code, "REQUEST_KEY_REUSED");
  });

  await t.test("operations list shows the grant", async () => {
    const { res, json } = await request("/v1/admin/operations?limit=10", {
      token,
    });
    assert.equal(res.status, 200);
    assert.equal(json.data.items.length, 1);
    assert.equal(json.data.items[0].points_delta, 50);
    assert.equal(json.data.items[0].reason, "测试发放");
  });

  await t.test("invalid player id is rejected", async () => {
    const { res, json } = await request("/v1/admin/players/not-a-uuid", {
      token,
    });
    assert.equal(res.status, 400);
    assert.equal(json.error.code, "INVALID_REQUEST");
  });

  await t.test("per-grant limit is enforced", async () => {
    const { res, json } = await request("/v1/admin/grants", {
      method: "POST",
      token,
      body: {
        request_key: "test-grant-too-large",
        player_id: "22222222-2222-4222-8222-222222222222",
        points: 10001,
        reason: "超限测试",
      },
    });
    assert.equal(res.status, 409);
    assert.equal(json.error.code, "ADMIN_LIMIT_EXCEEDED");
  });

  await t.test("blocked player cannot receive points", async () => {
    const { res, json } = await request("/v1/admin/grants", {
      method: "POST",
      token,
      body: {
        request_key: "test-grant-blocked",
        player_id: "44444444-4444-4444-8444-444444444444",
        points: 10,
        reason: "封禁测试",
      },
    });
    assert.equal(res.status, 403);
    assert.equal(json.error.code, "PLAYER_BLOCKED");
  });

  await t.test("viewer can read but cannot grant", async () => {
    const login = await request("/v1/auth/dev", {
      method: "POST",
      body: { subject: "dev-viewer" },
    });
    const viewerToken = login.json.data.game_token;

    const me = await request("/v1/admin/me", { token: viewerToken });
    assert.equal(me.res.status, 200);
    assert.equal(me.json.data.role, "viewer");

    const grant = await request("/v1/admin/grants", {
      method: "POST",
      token: viewerToken,
      body: {
        request_key: "viewer-grant",
        player_id: "22222222-2222-4222-8222-222222222222",
        points: 10,
        reason: "viewer 不应成功",
      },
    });
    assert.equal(grant.res.status, 403);
    assert.equal(grant.json.error.code, "FORBIDDEN");
  });
});
