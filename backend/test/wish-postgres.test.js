const { test } = require("node:test");
const assert = require("node:assert/strict");
const pg = require("pg");
const { createPostgresRepository } = require("../src/repositories/postgres");
const { wishPools, drawRequest, openPool } = require("../src/modules/wish/service");
const { buildWishPools } = require("../src/lib/wishPool");
const { requestHash } = require("../src/lib/canonical");

// 验证每次抽取只使用同一连接的事务，且在持锁后重新核验身份。
function fixture(t, pool = openPool()) {
  const events = [];
  const identity = { issuer: "guest:device", subject: "a".repeat(64), playerId: "player" };
  const player = { player_id: identity.playerId, status: "active", balance: "0" };
  const { pool_id, pool_version, cost_id, unit_cost } = pool.info;
  const request = drawRequest({ pool_id, count: 10, request_key: "draw", pool_version });
  const costItem = "resource." + cost_id;
  const state = { catalog: pool.items, balance: unit_cost * 10, prior: [], player, progress: [] };
  const conn = {
    release: () => events.push("release"),
    async query(sql, args) {
      if (["BEGIN", "COMMIT", "ROLLBACK"].includes(sql)) {
        events.push(sql.toLowerCase());
        return;
      }
      if (sql.includes("FROM game_players WHERE")) {
        assert.match(sql, /FOR UPDATE/);
        events.push("lock");
        return { rows: [player] };
      }
      if (sql.includes("FROM game_player_identities")) {
        events.push("identity");
        return { rows: [state.player] };
      }
      if (sql.includes("LEFT JOIN game_asset_ledger")) {
        assert.match(sql, /ORDER BY l.ledger_id DESC NULLS LAST, o.created_at DESC, o.operation_id DESC LIMIT \$4/);
        assert.match(sql, /result_json->>'pool_id' = \$3/);
        assert.doesNotMatch(sql, /resource\.gem/);
        assert.deepEqual(args, [identity.playerId, "draw", pool_id, 1]);
        return { rows: state.prior };
      }
      if (sql.includes("FROM game_operations")) return { rows: state.prior };
      if (sql.includes("JOIN game_operations")) {
        events.push("progress");
        assert.match(sql, /result_json->>'pool_id' = \$2 ORDER BY l.ledger_id DESC LIMIT 1/);
        assert.deepEqual(args, [identity.playerId, pool_id]);
        return { rows: state.progress };
      }
      if (sql.includes("FROM game_asset_ledger")) return { rows: [] };
      if (sql.includes("FROM game_inventory")) {
        assert.match(sql, /FOR UPDATE/);
        return { rows: [{ item_id: costItem, quantity: String(state.balance) }] };
      }
      if (sql.includes("FROM game_items")) {
        events.push("catalog");
        assert.match(sql, /item_id = ANY\(\$1::varchar\[\]\)/);
        assert.deepEqual(args, [pool.items]);
        state.onCatalog?.();
        return { rows: state.catalog.map(item_id => ({ item_id })) };
      }
      if (sql.startsWith("UPDATE game_inventory")) {
        events.push("debit");
        assert.deepEqual(args, [unit_cost * 10, identity.playerId, costItem, state.balance]);
        return { rowCount: 1 };
      }
      if (sql.startsWith("INSERT INTO game_inventory")) {
        events.push("awards");
        assert.match(sql, /ON CONFLICT \(player_id, item_id\) DO UPDATE SET quantity = game_inventory.quantity \+ EXCLUDED.quantity/);
        state.awards = args[1].map((id, i) => [args[0], id, args[2][i]]);
        return;
      }
      if (sql.startsWith("INSERT INTO game_asset_ledger")) {
        events.push("ledger");
        state.entry = args;
        if (state.failLedger) throw new Error("ledger failed");
        return;
      }
      if (sql.startsWith("INSERT INTO game_operations")) {
        events.push("receipt");
        if (state.fail) throw new Error("receipt failed");
        const [, actor, key, hash, owner, item, cost, result] = args;
        assert.deepEqual([actor, key, owner, item, cost], [identity.playerId, "draw", identity.playerId, costItem, unit_cost * 10]);
        state.prior = [{ request_hash: hash, result_json: JSON.parse(result) }];
        return;
      }
      assert.fail("未预期的 SQL " + sql);
    },
  };
  t.mock.method(pg, "Pool", function () { return { connect: async () => conn }; });
  const repo = createPostgresRepository({});
  return {
    state, events, draw: (input = request) => repo.drawWish(identity, input),
    history: () => repo.wishHistory(identity, { poolId: pool_id, requestKey: "draw", limit: 1 }),
  };
}

test("PostgreSQL 批量写入合并的皮肤数量，重试先读已提交结果，即使余额和目录已变化", async t => {
  const { draw, state, events } = fixture(t);
  const { result, inventory } = await draw();
  assert.deepEqual(events.splice(0), ["begin", "lock", "identity", "progress", "catalog", "debit", "awards", "ledger", "receipt", "commit", "release"]);
  assert.equal(state.entry[0], result.operation_id);
  assert.equal(state.entry[4], "wish");
  assert.deepEqual(JSON.parse(state.entry[5])[0], { id: "gem", before: 1600, after: 0, delta: -1600 });
  assert.equal(state.awards.length, new Set(result.rewards).size);
  for (const [player, item, quantity] of state.awards) {
    assert.equal(player, result.player_id);
    assert.equal(quantity, result.rewards.filter(id => "resource." + id === item).length);
    assert.equal(quantity, inventory[item.slice("resource.".length)]);
  }
  state.balance = 0;
  state.catalog = [];
  assert.deepEqual(await draw(), { result, inventory: {} });
  assert.deepEqual(events, ["begin", "lock", "identity", "commit", "release"]);
});

test("PostgreSQL 抽奖流水写入失败时回滚扣钻及发奖，缺少任意奖品时不扣钻", async t => {
  const { draw, state, events } = fixture(t);
  state.fail = true;
  await assert.rejects(draw(), /receipt failed/);
  assert.deepEqual(events.splice(0).slice(-6), ["debit", "awards", "ledger", "receipt", "rollback", "release"]);
  state.failLedger = true;
  await assert.rejects(draw(), /ledger failed/);
  assert.deepEqual(events.splice(0).slice(-5), ["debit", "awards", "ledger", "rollback", "release"]);
  state.catalog = state.catalog.slice(0, -1);
  await assert.rejects(draw(), { status: 503, code: "WISH_CATALOG_UNAVAILABLE" });
  assert.deepEqual(events, ["begin", "lock", "identity", "progress", "catalog", "rollback", "release"]);
});

test("历史星钻订单缺少池编号和资产流水时仍能重放，无需读取当期保底", async t => {
  const { state, events, draw } = fixture(t);
  const pool_version = "a".repeat(64);
  const request = drawRequest({ count: 1, request_key: "old", pool_version });
  const result = { request_key: "old", pool_version, cost: 160, rewards: ["char001001"] };
  state.prior = [{
    request_hash: requestHash({ action: "wish", count: 1, pool_version }),
    result_json: result,
  }];
  assert.deepEqual(await draw(request), { result, inventory: { gem: 1600 } });
  assert.deepEqual(events, ["begin", "lock", "identity", "commit", "release"]);
});

test("PostgreSQL 按玩家和池续算保底，非星钻池使用实际消耗，历史查旧单仍返回当前进度", async t => {
  const [pool] = buildWishPools(
    { pack: { name: "卡包", enabled: 1, costId: "packs", unitCost: 1, pityCount: 10, pityStars: 4 } },
    { pack: { char001001: { weight: 1 }, char001006: { weight: 1 } } },
    require("../src/config/tables/Resource.json"), require("../src/config/tables/WishSkin.json")
  );
  wishPools.push(pool);
  t.after(() => wishPools.pop());
  const { state, draw, history } = fixture(t, pool);
  state.progress = [{ result_json: { pity_after: 9 } }];
  const { result } = await draw();
  assert.equal(result.pity_before, 9);
  assert.equal(result.pity_draws[0], 1);
  assert.equal(result.rewards[0], "char001006");
  assert.deepEqual(JSON.parse(state.entry[5])[0], { id: "packs", before: 10, after: 0, delta: -10 });
  state.progress = [{ result_json: { pity_after: 4 } }];
  assert.deepEqual(await history(), { items: [result], inventory: {}, pity_after: 4 });
});

test("PostgreSQL 目录查询期间活动结束，终止结算且不写入任何数据", async t => {
  const pool = openPool();
  const { state, events, draw } = fixture(t, pool);
  state.onCatalog = () => t.mock.method(pool, "isOpen", () => false);
  await assert.rejects(draw(), { code: "WISH_POOL_CLOSED" });
  assert.deepEqual(events, ["begin", "lock", "identity", "progress", "catalog", "rollback", "release"]);
});

test("PostgreSQL 拒绝已绑定的游客令牌、已封禁和身份错配的玩家", async t => {
  const { draw, state, events } = fixture(t);
  state.player.guest_bound = true;
  await assert.rejects(draw(), { status: 401, code: "GUEST_ALREADY_BOUND" });
  state.player = { player_id: "other", status: "active" };
  await assert.rejects(draw(), { status: 401 });
  state.player = { player_id: "player", status: "blocked" };
  await assert.rejects(draw(), { status: 403, code: "PLAYER_BLOCKED" });
  assert.equal(events.filter(event => event === "rollback").length, 3);
  assert.ok(!events.includes("debit"));
});
