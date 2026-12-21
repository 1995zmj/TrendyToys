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
  const playerId = "11111111-1111-4111-8111-111111111111";
  const playerPath = `/v1/admin/players/${playerId}`;
  const adjust = (action, key, points, { auth = token, ...overrides } = {}) =>
    request(`/v1/admin/${action}`, {
      method: "POST",
      token: auth,
      body: {
        request_key: key,
        player_id: playerId,
        points,
        reason: "积分调整",
        ...overrides,
      },
    });
  const grant = (points) =>
    adjust("grants", "test-grant-1", points, { reason: "测试发放" });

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
    assert.equal(json.data.daily_deducted, 0);
  });

  await t.test("player search and detail work", async () => {
    const search = await request(
      `/v1/admin/players?q=${encodeURIComponent("测试")}`,
      { token }
    );
    assert.equal(search.res.status, 200);
    assert.equal(search.json.data.items.length, 3);

    const detail = await request(playerPath, { token });
    assert.equal(detail.res.status, 200);
    assert.equal(detail.json.data.balance, 100);
    assert.equal(detail.json.data.recent_ledger.length, 0);
  });

  await t.test("grant increases balance and is idempotent", async () => {
    const first = await grant(50);
    assert.equal(first.res.status, 200);
    assert.equal(first.json.data.points_delta, 50);
    assert.equal(first.json.data.balance_after, 150);
    assert.equal(first.json.data.admin_daily_granted, 50);
    assert.equal(first.json.data.admin_daily_deducted, 0);

    const second = await grant(50);
    assert.equal(second.res.status, 200);
    assert.deepEqual(second.json.data, first.json.data);
    const emptyNote = await adjust("grants", "test-grant-1", 50, { reason: "测试发放", internal_note: "  " });
    assert.deepEqual(emptyNote.json.data, first.json.data);

    const detail = await request(playerPath, { token });
    assert.equal(detail.json.data.balance, 150);
    assert.equal(detail.json.data.recent_ledger.length, 1);
    assert.equal(detail.json.data.recent_operations.length, 1);
  });

  await t.test("same request key with different payload is rejected", async () => {
    const { res, json } = await grant(60);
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

  await t.test("invalid deductions leave the balance, ledger and quota unchanged", async () => {
    const before = await request(playerPath, { token });
    for (const [points, overrides, status, code] of [
      [0, {}, 400, "INVALID_REQUEST"],
      [-1, {}, 400, "INVALID_REQUEST"],
      [1.5, {}, 400, "INVALID_REQUEST"],
      [true, {}, 400, "INVALID_REQUEST"],
      [1, { request_key: "" }, 400, "INVALID_REQUEST"],
      [1, { request_key: "请求编号" }, 400, "INVALID_REQUEST"],
      [1, { player_id: [playerId] }, 400, "INVALID_REQUEST"],
      [1, { reason: "   " }, 400, "INVALID_REASON"],
      [1, { reason: 1 }, 400, "INVALID_REASON"],
      [1, { reason: "字".repeat(501) }, 400, "INVALID_REASON"],
      [1, { internal_note: null }, 400, "INVALID_INTERNAL_NOTE"],
      [1, { internal_note: true }, 400, "INVALID_INTERNAL_NOTE"],
      [1, { internal_note: ["备注"] }, 400, "INVALID_INTERNAL_NOTE"],
      [1, { internal_note: "字".repeat(501) }, 400, "INVALID_INTERNAL_NOTE"],
      [151, {}, 409, "INSUFFICIENT_POINTS"],
      [50, { request_key: "test-grant-1", reason: "测试发放" }, 409, "REQUEST_KEY_REUSED"],
    ]) {
      const { res, json } = await adjust("deductions", `invalid-${points}`, points, overrides);
      assert.equal(res.status, status);
      assert.equal(json.error.code, code);
    }
    const after = await request(playerPath, { token });
    assert.deepEqual(after.json.data, before.json.data);
    const me = await request("/v1/admin/me", { token });
    assert.equal(me.json.data.daily_granted, 50);
    assert.equal(me.json.data.daily_deducted, 0);
  });

  await t.test("a deduction can reach zero and retries produce a single signed entry", async () => {
    const note = "📌".repeat(500);
    const deduct = (internal_note = note) => adjust("deductions", "deduct-all", 150, {
      reason: " 积分调整 ", internal_note,
    });
    const { res, json } = await deduct();
    assert.equal(res.status, 200);
    assert.equal(json.data.points, 150);
    assert.equal(json.data.points_delta, -150);
    assert.equal(json.data.balance_after, 0);
    assert.equal(json.data.admin_daily_granted, 50);
    assert.equal(json.data.admin_daily_deducted, 150);
    assert.deepEqual((await deduct(" " + note + "  ")).json.data, json.data);
    for (const changed of ["", "另一条备注"]) {
      const replay = await deduct(changed);
      assert.equal(replay.res.status, 409);
      assert.equal(replay.json.error.code, "REQUEST_KEY_REUSED");
    }

    const detail = await request(playerPath, { token });
    const { balance, recent_ledger, recent_operations } = detail.json.data;
    assert.equal(balance, 0);
    assert.equal(recent_ledger.length, 2);
    assert.equal(recent_ledger[0].delta, -150);
    assert.equal(recent_ledger[0].balance_before, 150);
    assert.equal(recent_ledger[0].balance_after, 0);
    const history = await request(`/v1/admin/operations?player_id=${playerId}`, { token });
    for (const entries of [recent_ledger, recent_operations, history.json.data.items]) {
      assert.equal(entries.length, 2);
      assert.equal(entries[0].operation_id, json.data.operation_id);
      assert.equal(entries[0].kind, "admin_deduct");
      assert.equal(entries[0].status, "completed");
      assert.equal(entries[0].admin_id, "aaaaaaaa-aaaa-4aaa-8aaa-aaaaaaaaaaaa");
      assert.equal(entries[0].points_delta, -150);
      assert.equal(entries[0].reason, "积分调整");
      assert.equal(entries[0].internal_note, note);
      assert.equal(entries[0].balance_before, 150);
      assert.equal(entries[0].balance_after, 0);
      assert.equal(entries[1].kind, "admin_grant");
      assert.equal(entries[1].reason, "测试发放");
      assert.equal(entries[1].internal_note, "");
      assert.equal(entries[1].balance_before, 100);
      assert.equal(entries[1].balance_after, 150);
    }
    const me = await request("/v1/admin/me", { token });
    assert.equal(me.json.data.daily_granted, 50);
    assert.equal(me.json.data.daily_deducted, 150);
  });

  await t.test("invalid player id is rejected", async () => {
    const { res, json } = await request("/v1/admin/players/not-a-uuid", {
      token,
    });
    assert.equal(res.status, 400);
    assert.equal(json.error.code, "INVALID_REQUEST");
  });

  await t.test("per-grant limit is enforced", async () => {
    const { res, json } = await adjust("grants", "test-grant-too-large", 10001);
    assert.equal(res.status, 409);
    assert.equal(json.error.code, "ADMIN_LIMIT_EXCEEDED");
  });

  await t.test("blocked players cannot have their points adjusted", async () => {
    for (const action of ["grants", "deductions"]) {
      const { res, json } = await adjust(action, `blocked-${action}`, 10, {
        player_id: "44444444-4444-4444-8444-444444444444",
      });
      assert.equal(res.status, 403);
      assert.equal(json.error.code, "PLAYER_BLOCKED");
    }
  });

  await t.test("viewer can read but cannot grant or deduct", async () => {
    const login = await request("/v1/auth/dev", {
      method: "POST",
      body: { subject: "dev-viewer" },
    });
    const viewerToken = login.json.data.game_token;

    const me = await request("/v1/admin/me", { token: viewerToken });
    assert.equal(me.res.status, 200);
    assert.equal(me.json.data.role, "viewer");

    for (const action of ["grants", "deductions"]) {
      const { res, json } = await adjust(action, `viewer-${action}`, 10, { auth: viewerToken });
      assert.equal(res.status, 403);
      assert.equal(json.error.code, "FORBIDDEN");
    }
  });

  await t.test("operators have independent grant and deduction limits", async (t) => {
    const admin = await repo.getAdminByAuthUid("dev-admin");
    const original = { ...admin };
    t.after(() => Object.assign(admin, original));
    Object.assign(admin, { role: "operator", per_grant_limit: 100, daily_grant_limit: 200 });
    const player = { player_id: "33333333-3333-4333-8333-333333333333" };
    const issued = await adjust("grants", "operator-grant", 100, player);
    assert.equal(issued.res.status, 200);
    assert.equal(issued.json.data.admin_daily_granted, 150);
    assert.equal(issued.json.data.admin_daily_deducted, 150);
    const deduct = await adjust("deductions", "operator-deduct", 50, player);
    assert.equal(deduct.res.status, 200);
    assert.equal(deduct.json.data.admin_daily_deducted, 200);
    for (const [action, points] of [["deductions", 1], ["grants", 51]]) {
      const { res, json } = await adjust(action, `over-daily-${action}`, points, player);
      assert.equal(res.status, 409);
      assert.equal(json.error.code, "ADMIN_LIMIT_EXCEEDED");
    }
    admin.daily_grant_limit = 500;
    const over = await adjust("deductions", "over-per-deduct", 101, player);
    assert.equal(over.res.status, 409);
    assert.equal(over.json.error.code, "ADMIN_LIMIT_EXCEEDED");
  });

  await t.test("concurrent deductions cannot spend the same points twice", async () => {
    const player = { player_id: "22222222-2222-4222-8222-222222222222" };
    const credit = await adjust("grants", "concurrent-credit", 100, player);
    assert.equal(credit.json.data.balance_after, 100);
    const results = await Promise.all([
      adjust("deductions", "concurrent-a", 80, player),
      adjust("deductions", "concurrent-b", 80, player),
    ]);
    assert.deepEqual(results.map(r => r.res.status).sort(), [200, 409]);
    assert.equal(results.find(r => r.res.status === 409).json.error.code, "INSUFFICIENT_POINTS");
    const detail = await request(`/v1/admin/players/${player.player_id}`, { token });
    assert.equal(detail.json.data.balance, 20);
    assert.deepEqual(detail.json.data.recent_ledger.map(row => row.delta), [-80, 100]);
  });
});
