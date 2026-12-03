process.env.NODE_ENV = "test";
process.env.DB_DRIVER = "memory";
process.env.DEV_LOGIN_ENABLED = "false";
process.env.GAME_JWT_SECRET = "test-only-secret";
process.env.SERVE_ADMIN_WEB = "false";
process.env.WECHAT_APPID = "wx-test-appid";
process.env.WECHAT_LOGIN_MOCK = "true";
process.env.GM_SELF_DELETE_ENABLED = "true";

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

async function loginWechat(code) {
  const { json } = await request("/v1/auth/wechat", {
    method: "POST",
    body: { code },
  });
  return { token: json.data.game_token, player: json.data.player };
}

test("player can GM-delete their own account only", async () => {
  const first = await loginWechat("gm-self-code-1");
  assert.equal(first.player.is_new, true);

  const noToken = await request("/v1/gm/self/delete", { method: "POST" });
  assert.equal(noToken.res.status, 401);

  const points = await request("/v1/gm/self/points", {
    method: "POST",
    token: first.token,
    body: { points: 1000 },
  });
  assert.equal(points.res.status, 200);
  assert.equal(points.json.data.balance_after, 1000);

  const deleted = await request("/v1/gm/self/delete", {
    method: "POST",
    token: first.token,
  });
  assert.equal(deleted.res.status, 200);
  assert.equal(deleted.json.data.player_id, first.player.player_id);
  assert.equal(deleted.json.data.deleted_by, "self");
  assert.equal(deleted.json.data.deleted.game_players, 1);
  assert.equal(deleted.json.data.deleted.game_operations, 1);
  assert.equal(deleted.json.data.deleted.game_point_ledger, 1);

  const reuse = await request("/v1/gm/self/delete", {
    method: "POST",
    token: first.token,
  });
  assert.equal(reuse.res.status, 401);

  const second = await loginWechat("gm-self-code-2");
  assert.equal(second.player.is_new, true);
  assert.notEqual(second.player.player_id, first.player.player_id);
});
