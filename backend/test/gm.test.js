process.env.NODE_ENV = "test";
process.env.DB_DRIVER = "memory";
process.env.DEV_LOGIN_ENABLED = "true";
process.env.GAME_JWT_SECRET = "test-only-secret";
process.env.SERVE_ADMIN_WEB = "false";
process.env.WECHAT_APPID = "wx-test-appid";
process.env.WECHAT_LOGIN_MOCK = "true";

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

async function loginDev(subject) {
  const { json } = await request("/v1/auth/dev", {
    method: "POST",
    body: { subject },
  });
  return json.data.game_token;
}

async function loginWechat(code) {
  const { json } = await request("/v1/auth/wechat", {
    method: "POST",
    body: { code },
  });
  return json.data.player;
}

test("GM can delete a player and the next login creates a new one", async () => {
  const ownerToken = await loginDev("dev-admin");
  const viewerToken = await loginDev("dev-viewer");
  const player = await loginWechat("gm-code-12345");
  assert.match(player.player_id, /^[0-9a-f-]{36}$/);
  assert.equal(player.is_new, true);

  const path = `/v1/admin/players/${player.player_id}/delete`;

  const viewerDelete = await request(path, {
    method: "POST",
    token: viewerToken,
    body: { confirm_player_id: player.player_id },
  });
  assert.equal(viewerDelete.res.status, 403);

  const mismatch = await request(path, {
    method: "POST",
    token: ownerToken,
    body: { confirm_player_id: "not-the-player" },
  });
  assert.equal(mismatch.res.status, 400);
  assert.equal(mismatch.json.error.code, "CONFIRM_REQUIRED");

  const deleted = await request(path, {
    method: "POST",
    token: ownerToken,
    body: { confirm_player_id: player.player_id },
  });
  assert.equal(deleted.res.status, 200);
  assert.equal(deleted.json.data.player_id, player.player_id);
  assert.equal(deleted.json.data.deleted.game_players, 1);
  assert.equal(deleted.json.data.deleted.game_player_identities, 1);
  assert.equal(deleted.json.data.deleted.game_point_accounts, 1);

  const search = await request(
    `/v1/admin/players?q=${encodeURIComponent(player.player_id)}`,
    { token: ownerToken }
  );
  assert.equal(search.res.status, 200);
  assert.equal(search.json.data.items.length, 0);

  const again = await loginWechat("gm-code-67890");
  assert.equal(again.is_new, true);
  assert.notEqual(again.player_id, player.player_id);

  const missing = await request(path, {
    method: "POST",
    token: ownerToken,
    body: { confirm_player_id: player.player_id },
  });
  assert.equal(missing.res.status, 404);
});
