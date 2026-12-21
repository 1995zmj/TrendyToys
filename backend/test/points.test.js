process.env.NODE_ENV = "test";
process.env.DB_DRIVER = "memory";

const { test } = require("node:test");
const assert = require("node:assert/strict");
const { createApp } = require("../src/index");
const { createMemoryRepository } = require("../src/repositories/memory");

async function fixture(t) {
  const repo = createMemoryRepository({});
  const cfg = {
    jwtSecret: "points-test-only", tokenTtlSeconds: 3600, devLoginEnabled: true,
    wechat: { appId: "wx-test", mock: true }, gmSelfDeleteEnabled: true,
  };
  const server = createApp({ repo, cfg });
  await new Promise(resolve => server.listen(0, "127.0.0.1", resolve));
  t.after(async () => {
    await new Promise(resolve => server.close(resolve));
    await repo.close();
  });
  async function request(path, token, body, expected = 200) {
    const response = await fetch(`http://127.0.0.1:${server.address().port}/v1/${path}`, {
      method: body ? "POST" : "GET",
      headers: { "Content-Type": "application/json", ...(token && { Authorization: "Bearer " + token }) },
      body: JSON.stringify(body),
    });
    const json = await response.json();
    assert.equal(response.status, expected, path + " " + (json.error?.code ?? ""));
    if (expected !== 200) assert.equal(json.data, undefined);
    if (expected === 400) assert.equal(json.error.code, "INVALID_REQUEST");
    return json.data;
  }
  const { game_token: admin } = await request("auth/dev", null, {});
  const { game_token: token, player } = await request("auth/guest", null, {});
  const history = (query = "") => request("points/history" + query, token);
  let next = 1;
  const adjust = (delta, reason = "活动奖励", target = player) => request("admin/grants", admin, {
    player_id: target.player_id, points: Math.abs(delta), request_key: "change-" + next++, reason,
  });
  return { request, admin, token, player, history, adjust };
}

test("缺失或未分类的积分说明仅后台可查，空白及跨玩家原因留空", async () => {
  const { createPointsMemory } = require("../src/modules/points/memory");
  const ledger = ["missing", "empty", "other", "matched", "legacy", "unspecified"].map((operation_id, i) => ({
    ledger_id: i + 1, player_id: "me", operation_id, delta: 1, balance_before: i, balance_after: i + 1,
    created_at: new Date(),
  }));
  const operations = [
    { operation_id: "empty", player_id: "me", reason: " \t\n ", internal_note: "" },
    { operation_id: "other", player_id: "someone", reason: "不能显示给其他人", internal_note: "" },
    { operation_id: "matched", player_id: "me", reason: "补发", internal_note: "", admin_id: "hidden" },
    { operation_id: "legacy", player_id: "me", kind: "admin_grant", points_delta: 1, reason: "旧工单", internal_note: null },
    { operation_id: "unspecified", player_id: "me", kind: "admin_grant", points_delta: 1, reason: "旧说明" },
    { operation_id: "wish", player_id: "me", kind: "item_use", points_delta: 0, reason: "wish" },
  ];
  const findPlayer = () => ({ player_id: "me", balance: 6 });
  const repo = createPointsMemory({ ledger, operations }, findPlayer);
  const { items } = await repo.pointsHistory({}, { limit: 6 });
  assert.deepEqual(items.map(row => [row.ledger_id, row.reason]), [
    ["6", ""], ["5", ""], ["4", "补发"], ["3", ""], ["2", ""], ["1", ""],
  ]);
  assert.ok(ledger.every(row => !Object.hasOwn(row, "reason")));
});

test("积分明细拒绝代查、非法或重复参数、管理令牌和失效的游客身份", async t => {
  const { request, admin, token, player, history, adjust } = await fixture(t);
  for (const invalid of [undefined, "bad-token", admin]) {
    await request("points/history", invalid, undefined, 401);
  }
  for (const query of [
    "player_id=" + player.player_id, "offset=1", "request_key=foo", "limit=1&limit=2", "limit=0",
    "limit=51", "limit=1.5", "limit=", "limit=01", "before=1&before=2", "before=", "before=-1",
    "before=0", "before=01", "before=1.5", "before=1e3", "before=18446744073709551616",
  ]) await request("points/history?" + query, token, undefined, 400);
  await request("points/history", token, {}, 404);
  await adjust(50);
  const original = await history();
  const bound = await request("auth/bind/wechat", token, { code: "bind-code" });
  await request("points/history", token, undefined, 401);
  assert.deepEqual(await request("points/history", bound.game_token), original);
});

test("MySQL 积分明细在事务内复核玩家，按 BIGINT 比较游标并保留完整流水号", async t => {
  const mysql = require("mysql2/promise");
  const { createMysqlRepository } = require("../src/repositories/mysql");
  const identity = { issuer: "guest:device", subject: "a".repeat(64), playerId: "player" };
  const player = { player_id: identity.playerId, status: "active", balance: 6 };
  const events = [];
  const row = {
    ledger_id: "18446744073709551614", delta: "-1", balance_before: 7, balance_after: 6,
    created_at: new Date(), reason: "退回多发积分", operation_id: "hidden", admin_id: "hidden",
  };
  const conn = {
    beginTransaction: async () => events.push("begin"),
    commit: async () => events.push("commit"),
    rollback: async () => events.push("rollback"),
    release: () => events.push("release"),
    async query(sql, args) {
      if (sql.startsWith("SET ")) return;
      if (sql.includes("FROM game_players WHERE")) {
        assert.match(sql, /FOR UPDATE/);
        assert.deepEqual(args, [identity.playerId]);
        events.push("lock");
        return [[player]];
      }
      if (sql.includes("FROM game_player_identities")) {
        assert.doesNotMatch(sql, /game_inventory/);
        events.push("identity");
        return [[player]];
      }
      events.push("ledger");
      assert.match(sql, /FROM game_point_ledger l\s+LEFT JOIN game_operations o ON o.operation_id = l.operation_id AND o.player_id = l.player_id/);
      assert.match(sql, /WHERE l.player_id = CONVERT\(\? USING ascii\)/);
      assert.match(sql, /CASE WHEN o.internal_note IS NOT NULL THEN o.reason ELSE '' END AS reason/);
      assert.equal(sql.match(/internal_note/g).length, 1);
      assert.doesNotMatch(sql, /admin_id|actor_id|request_key|result_json/);
      assert.match(sql, /CAST\(l.ledger_id AS CHAR\) AS ledger_id/);
      assert.match(sql, /ORDER BY l.ledger_id DESC LIMIT \?/);
      if (args.length === 2) {
        assert.doesNotMatch(sql, /ledger_id </);
        assert.deepEqual(args, [identity.playerId, 6]);
        return [[{ ...row, reason: null }]];
      }
      assert.match(sql, /AND l.ledger_id < CAST\(\? AS UNSIGNED\)/);
      assert.deepEqual(args, [identity.playerId, "18446744073709551615", 2]);
      return [[row, { ...row, ledger_id: "18446744073709551613" }]];
    },
  };
  t.mock.method(mysql, "createPool", () => ({ getConnection: async () => conn }));
  const repo = createMysqlRepository({});
  const page = await repo.pointsHistory(identity, { limit: 1, before: "18446744073709551615" });
  assert.deepEqual(page, {
    balance: 6, next_before: row.ledger_id,
    items: [{
      ledger_id: row.ledger_id, delta: -1, balance_before: 7, balance_after: 6,
      reason: "退回多发积分", created_at: row.created_at.toISOString(),
    }],
  });
  assert.deepEqual(events.splice(0), ["begin", "lock", "identity", "ledger", "commit", "release"]);
  assert.deepEqual(await repo.pointsHistory(identity, { limit: 5 }), {
    balance: 6, items: [{ ...page.items[0], reason: "" }], next_before: null,
  });
  events.length = 0;
  player.guest_bound = 1;
  await assert.rejects(repo.pointsHistory(identity, { limit: 5 }), { code: "GUEST_ALREADY_BOUND" });
  assert.deepEqual(events, ["begin", "lock", "identity", "rollback", "release"]);
});
