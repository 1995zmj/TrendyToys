process.env.NODE_ENV = "test";
process.env.DB_DRIVER = "memory";
process.env.DEV_LOGIN_ENABLED = "false";
process.env.GAME_JWT_SECRET = "test-only-secret";
process.env.SERVE_ADMIN_WEB = "false";
process.env.WECHAT_APPID = "wx-test-appid";
process.env.WECHAT_LOGIN_MOCK = "true";
process.env.DOUYIN_APPID = "tt-test-appid";
process.env.DOUYIN_LOGIN_MOCK = "true";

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

test("wechat player login", async (t) => {
  let firstPlayerId = "";
  let firstName = "";

  await t.test("mock code returns a game token and a player", async () => {
    const { res, json } = await request("/v1/auth/wechat", {
      method: "POST",
      body: { code: "mockcode123" },
    });
    assert.equal(res.status, 200);
    assert.equal(json.ok, true);
    assert.ok(json.data.game_token);
    assert.equal(json.data.platform, "wechat");
    assert.match(json.data.player.player_id, /^[0-9a-f-]{36}$/);
    assert.ok(json.data.player.display_name.startsWith("微信玩家"));
    assert.equal(json.data.player.is_new, true);
    firstPlayerId = json.data.player.player_id;
    firstName = json.data.player.display_name;
  });

  await t.test("same openid maps to the same player", async () => {
    const { res, json } = await request("/v1/auth/wechat", {
      method: "POST",
      body: { code: "anothercode456" },
    });
    assert.equal(res.status, 200);
    assert.equal(json.data.player.player_id, firstPlayerId);
    assert.equal(json.data.player.is_new, false);
  });

  await t.test("existing player keeps the first-login name", async () => {
    const { res, json } = await request("/v1/auth/wechat", {
      method: "POST",
      body: { code: "nicknamecode789", nickname: "小明" },
    });
    assert.equal(res.status, 200);
    assert.equal(json.data.player.player_id, firstPlayerId);
    assert.equal(json.data.player.display_name, firstName);
  });

  await t.test("placeholder nickname is ignored for an existing player", async () => {
    const { res, json } = await request("/v1/auth/wechat", {
      method: "POST",
      body: { code: "placeholder123", nickname: "微信用户" },
    });
    assert.equal(res.status, 200);
    assert.equal(json.data.player.display_name, firstName);
  });

  await t.test("short code is rejected", async () => {
    const { res, json } = await request("/v1/auth/wechat", {
      method: "POST",
      body: { code: "x" },
    });
    assert.equal(res.status, 400);
    assert.equal(json.error.code, "INVALID_REQUEST");
  });
});

test("wechat login is unavailable without credentials", async () => {
  const originalMock = config.wechat.mock;
  const originalAppId = config.wechat.appId;
  const originalSecret = config.wechat.appSecret;
  config.wechat.mock = false;
  config.wechat.appId = "";
  config.wechat.appSecret = "";

  try {
    const { res, json } = await request("/v1/auth/wechat", {
      method: "POST",
      body: { code: "mockcode123" },
    });
    assert.equal(res.status, 503);
    assert.equal(json.error.code, "WECHAT_LOGIN_UNAVAILABLE");
  } finally {
    config.wechat.mock = originalMock;
    config.wechat.appId = originalAppId;
    config.wechat.appSecret = originalSecret;
  }
});

test("douyin player login", async (t) => {
  let firstPlayerId = "";

  await t.test("code returns a game token and a douyin player", async () => {
    const { res, json } = await request("/v1/auth/douyin", {
      method: "POST",
      body: { code: "mockdouyincode123" },
    });
    assert.equal(res.status, 200);
    assert.equal(json.ok, true);
    assert.ok(json.data.game_token);
    assert.equal(json.data.platform, "douyin");
    assert.match(json.data.player.player_id, /^[0-9a-f-]{36}$/);
    assert.ok(json.data.player.display_name.startsWith("抖音玩家"));
    assert.equal(json.data.player.is_new, true);
    firstPlayerId = json.data.player.player_id;
  });

  await t.test("same openid maps to the same player", async () => {
    const { res, json } = await request("/v1/auth/douyin", {
      method: "POST",
      body: { code: "anotherdouyincode456" },
    });
    assert.equal(res.status, 200);
    assert.equal(json.data.player.player_id, firstPlayerId);
    assert.equal(json.data.player.is_new, false);
  });

  await t.test("anonymous code creates a separate anonymous player", async () => {
    const { res, json } = await request("/v1/auth/douyin", {
      method: "POST",
      body: { anonymous_code: "anoncode123" },
    });
    assert.equal(res.status, 200);
    assert.equal(json.data.platform, "douyin");
    assert.ok(json.data.player.player_id);
    assert.notEqual(json.data.player.player_id, firstPlayerId);
  });

  await t.test("missing both codes is rejected", async () => {
    const { res, json } = await request("/v1/auth/douyin", {
      method: "POST",
      body: {},
    });
    assert.equal(res.status, 400);
    assert.equal(json.error.code, "INVALID_REQUEST");
  });
});

test("douyin login is unavailable without credentials", async () => {
  const originalMock = config.douyin.mock;
  const originalAppId = config.douyin.appId;
  const originalSecret = config.douyin.appSecret;
  config.douyin.mock = false;
  config.douyin.appId = "";
  config.douyin.appSecret = "";

  try {
    const { res, json } = await request("/v1/auth/douyin", {
      method: "POST",
      body: { code: "mockdouyincode123" },
    });
    assert.equal(res.status, 503);
    assert.equal(json.error.code, "DOUYIN_LOGIN_UNAVAILABLE");
  } finally {
    config.douyin.mock = originalMock;
    config.douyin.appId = originalAppId;
    config.douyin.appSecret = originalSecret;
  }
});

test("guest login creates a server account and resumes it", async () => {
  const { createHash } = require("node:crypto");
  const { verifyGameToken } = require("../src/lib/jwt");
  const first = await request("/v1/auth/guest", { method: "POST", body: {} });
  assert.equal(first.res.status, 200);
  const data = first.json.data;
  assert.match(data.guest_key, /^[0-9a-f]{64}$/);
  assert.equal(data.player.is_new, true);
  assert.match(data.player.player_id, /^[0-9a-f-]{36}$/);
  assert.equal(data.platform, "guest");
  const payload = verifyGameToken(data.game_token, config.jwtSecret);
  assert.equal(payload.idp, "guest:device");
  assert.equal(payload.sub, createHash("sha256").update(data.guest_key).digest("hex"));
  const stored = await repo.getPlayerByIdentity(payload.idp, payload.sub);
  assert.equal(stored.player_id, data.player.player_id);
  const again = await request("/v1/auth/guest", {
    method: "POST", body: { guest_key: data.guest_key },
  });
  assert.equal(again.res.status, 200);
  assert.equal(again.json.data.player.player_id, data.player.player_id);
  assert.equal(again.json.data.player.is_new, false);
  const other = await request("/v1/auth/guest", { method: "POST", body: {} });
  assert.notEqual(other.json.data.player.player_id, data.player.player_id);
});

test("invalid guest credentials do not create accounts", async () => {
  for (const key of [null, "", "guest_12345678", 123, "a".repeat(64)]) {
    const { res, json } = await request("/v1/auth/guest", {
      method: "POST", body: { guest_key: key },
    });
    assert.equal(res.status, key === "a".repeat(64) ? 401 : 400);
    assert.equal(json.ok, false);
  }
});

test("blocked guest cannot log in", async () => {
  const provision = repo.provisionPlayer;
  repo.provisionPlayer = async () => ({ player_id: "blocked-guest", status: "blocked" });
  try {
    const result = await request("/v1/auth/guest", { method: "POST", body: {} });
    assert.equal(result.res.status, 403);
    assert.equal(result.json.error.code, "PLAYER_BLOCKED");
  } finally {
    repo.provisionPlayer = provision;
  }
});
