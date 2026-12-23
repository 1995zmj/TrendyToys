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
  const adjust = (delta, reason = "活动奖励", target = player) => request(delta > 0 ? "admin/grants" : "admin/deductions", admin, {
    player_id: target.player_id, points: Math.abs(delta), request_key: "change-" + next++, reason,
  });
  return { request, admin, token, player, history, adjust };
}

test("积分明细按本人流水号倒序翻页，新入账不重复或遗漏旧记录", async t => {
  const { request, history, adjust } = await fixture(t);
  assert.deepEqual(await history(), { balance: 0, items: [], next_before: null });
  const other = await request("auth/guest", null, {});
  const longReason = "累计签到".repeat(125);
  await adjust(10, longReason);
  await adjust(99, "另一位玩家的奖励", other.player);
  for (const delta of [1, 2, 3, 4, 5, 6]) await adjust(delta);
  await adjust(-7, "撤销重复奖励");
  const first = await history();
  assert.deepEqual(first.items.map(row => row.ledger_id), ["9", "8", "7", "6", "5"]);
  assert.equal(first.balance, 24);
  assert.equal(first.next_before, "5");
  const latest = first.items[0];
  assert.deepEqual(latest, {
    ledger_id: "9", delta: -7, balance_before: 31, balance_after: 24, reason: "撤销重复奖励",
    created_at: new Date(latest.created_at).toISOString(),
  });
  await adjust(8);
  const second = await history("?limit=3&before=" + first.next_before);
  assert.deepEqual(second.items.map(row => row.ledger_id), ["4", "3", "1"]);
  assert.deepEqual(second.items.map(row => row.reason), ["活动奖励", "活动奖励", longReason]);
  assert.equal(second.balance, 32);
  assert.equal(second.next_before, null);
  assert.deepEqual(await history("?before=1"), { balance: 32, items: [], next_before: null });
  const all = await history("?before=18446744073709551615&limit=50");
  assert.deepEqual(all.items.slice(1), [...first.items, ...second.items]);
  assert.equal(all.items[0].ledger_id, "10");
  assert.ok(all.items.every(row => row.reason !== "另一位玩家的奖励"));
  const theirs = await request("points/history?limit=1", other.game_token);
  assert.equal(theirs.balance, 99);
  assert.deepEqual(theirs.items.map(row => row.ledger_id), ["2"]);
  assert.equal(theirs.items[0].reason, "另一位玩家的奖励");
  assert.equal(theirs.next_before, null);
});

test("玩家只看到发放和扣除的公开原因，GM 说明和操作人员仅在后台可见", async t => {
  const { request, history, admin, token, player } = await fixture(t);
  const { player_id } = player;
  await request("admin/grants", admin, {
    player_id, points: 50, request_key: "grant", reason: "  活动补发 ", internal_note: "  核对工单 123 ",
  });
  await request("admin/deductions", admin, {
    player_id, points: 20, request_key: "deduct", reason: "退回重复奖励", internal_note: "内部审核记录",
  });
  await request("gm/self/points", token, { points: 5 });
  const { items } = await history();
  assert.deepEqual(items.map(row => row.reason), ["积分发放", "退回重复奖励", "活动补发"]);
  for (const row of items) {
    assert.deepEqual(Object.keys(row).sort(), ["balance_after", "balance_before", "created_at", "delta", "ledger_id", "reason"]);
  }
  const detail = await request("admin/players/" + player_id, admin);
  assert.deepEqual(detail.recent_operations.map(op => op.internal_note), ["GM 自助加积分", "内部审核记录", "核对工单 123"]);
});

test("缺失或未分类的积分说明仅后台可查，空白及跨玩家原因留空，普通祈愿保留原类型", async () => {
  const { createPointsMemory } = require("../src/modules/points/memory");
  const { createAdminMemory } = require("../src/admin/memory");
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
  const admin = createAdminMemory({ ledger, operations, findPlayer });
  const { recent_operations: recent } = await admin.getPlayerDetail("me");
  assert.equal(recent[0].reason, "wish");
  assert.equal(recent[0].internal_note, "");
  assert.equal(recent[0].balance_after, null);
  for (const rows of [recent.slice(1, 3), await admin.listOperations(5, "me")]) {
    assert.deepEqual(rows.map(op => [op.reason, op.internal_note, op.balance_before, op.balance_after]), [
      ["", "旧说明", 5, 6], ["", "旧工单", 4, 5],
    ]);
  }
  // 让所有积分操作都落在「最近操作」前 20 条之外，积分流水仍须直接提供完整的操作详情。
  for (let i = 0; i < 20; i++) {
    operations.push({ operation_id: "wish-" + i, player_id: "me", kind: "item_use", points_delta: 0, reason: "wish" });
  }
  const detail = await admin.getPlayerDetail("me");
  assert.ok(detail.recent_operations.every(op => op.kind === "item_use"));
  assert.deepEqual(detail.recent_ledger.map(row => [row.operation_id, row.reason, row.internal_note]), [
    ["unspecified", "", "旧说明"], ["legacy", "", "旧工单"], ["matched", "补发", ""],
    ["other", "", ""], ["empty", " \t\n ", ""], ["missing", "", ""],
  ]);
  assert.equal(detail.recent_ledger[2].admin_id, "hidden");
  for (const index of [3, 5]) {
    const row = detail.recent_ledger[index];
    assert.equal(row.ledger_id, 6 - index);
    assert.equal(row.delta, 1);
    assert.equal(row.points_delta, 1);
    assert.equal(row.admin_id, null);
    assert.equal(row.kind, null);
    assert.equal(row.status, null);
  }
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
  await request("admin/players/" + player.player_id + "/profile", admin, {
    display_name: player.display_name, expected_display_name: player.display_name,
    expected_status: "active", status: "blocked",
  });
  await request("points/history", bound.game_token, undefined, 403);
});

test("PostgreSQL 积分明细在事务内复核玩家，按 BIGINT 比较游标并保留完整流水号", async t => {
  const pg = require("pg");
  const { createPostgresRepository } = require("../src/repositories/postgres");
  const identity = { issuer: "guest:device", subject: "a".repeat(64), playerId: "player" };
  const player = { player_id: identity.playerId, status: "active", balance: "6" };
  const events = [];
  const row = {
    ledger_id: "9223372036854775806", delta: "-1", balance_before: "7", balance_after: "6",
    created_at: new Date(), reason: "退回多发积分", operation_id: "hidden", admin_id: "hidden",
  };
  const conn = {
    release: () => events.push("release"),
    async query(sql, args) {
      if (["BEGIN", "COMMIT", "ROLLBACK"].includes(sql)) {
        events.push(sql.toLowerCase());
        return;
      }
      if (sql.includes("FROM game_players WHERE")) {
        assert.match(sql, /FOR UPDATE/);
        assert.deepEqual(args, [identity.playerId]);
        events.push("lock");
        return { rows: [player] };
      }
      if (sql.includes("FROM game_player_identities")) {
        assert.doesNotMatch(sql, /game_inventory/);
        events.push("identity");
        return { rows: [player] };
      }
      events.push("ledger");
      assert.match(sql, /FROM game_point_ledger l\s+LEFT JOIN game_operations o ON o.operation_id = l.operation_id AND o.player_id = l.player_id/);
      assert.match(sql, /WHERE l.player_id = \$1/);
      assert.match(sql, /CASE WHEN o.internal_note IS NOT NULL THEN o.reason ELSE '' END AS reason/);
      assert.equal(sql.match(/internal_note/g).length, 1);
      assert.doesNotMatch(sql, /admin_id|actor_id|request_key|result_json/);
      assert.match(sql, /l.ledger_id::text AS ledger_id/);
      assert.match(sql, /ORDER BY l.ledger_id DESC LIMIT \$[23]/);
      if (args.length === 2) {
        assert.doesNotMatch(sql, /ledger_id </);
        assert.deepEqual(args, [identity.playerId, 6]);
        return { rows: [{ ...row, reason: null }] };
      }
      assert.match(sql, /AND l.ledger_id < \$2/);
      assert.deepEqual(args, [identity.playerId, "9223372036854775807", 2]);
      return { rows: [row, { ...row, ledger_id: "9223372036854775805" }] };
    },
  };
  t.mock.method(pg, "Pool", function () { return { connect: async () => conn }; });
  const repo = createPostgresRepository({});
  const page = await repo.pointsHistory(identity, { limit: 1, before: "9223372036854775807" });
  assert.deepEqual(page, {
    balance: 6, next_before: row.ledger_id,
    items: [{
      ledger_id: row.ledger_id, delta: -1, balance_before: 7, balance_after: 6,
      reason: "退回多发积分", created_at: row.created_at.toISOString(),
    }],
  });
  assert.deepEqual(events.splice(0), ["begin", "lock", "identity", "ledger", "commit", "release"]);
  for (const before of [undefined, "9223372036854775808", "18446744073709551615"]) {
    assert.deepEqual(await repo.pointsHistory(identity, { limit: 5, before }), {
      balance: 6, items: [{ ...page.items[0], reason: "" }], next_before: null,
    });
  }
  events.length = 0;
  player.guest_bound = true;
  await assert.rejects(repo.pointsHistory(identity, { limit: 5 }), { code: "GUEST_ALREADY_BOUND" });
  assert.deepEqual(events, ["begin", "lock", "identity", "rollback", "release"]);
});
