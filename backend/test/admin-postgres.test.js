const { test } = require("node:test");
const assert = require("node:assert/strict");
const pg = require("pg");
const { createAdminPostgres } = require("../src/admin/postgres");
const { createPostgresRepository } = require("../src/repositories/postgres");
const { grantPoints, deductPoints } = require("../src/admin/service");
const { updatePlayerContacts, updatePlayerProfile } = require("../src/admin/players");
const { requestHash } = require("../src/lib/canonical");

const admin = {
  admin_id: "admin", role: "operator", enabled: true, per_grant_limit: 100, daily_grant_limit: 500,
};
const input = {
  player_id: "11111111-1111-4111-8111-111111111111", request_key: "adjust", points: 60, reason: "测试",
};

function fixture(t) {
  const events = [];
  const state = { balance: 100, prior: [] };
  const conn = {
    release: () => events.push("release"),
    async query(sql, args) {
      if (sql.startsWith("UPDATE game_players SET contact_phone")) {
        assert.match(sql, /^UPDATE game_players SET contact_phone = \$1, contact_email = \$2, contact_version = \$3/);
        if (args.length === 6) assert.match(sql, /display_name = \$4, status = \$5\s+WHERE player_id = \$6/);
        else assert.match(sql, /WHERE player_id = \$4/);
        events.push("saveContacts");
        if (state.contactError) throw state.contactError;
        state.contactUpdate = args;
        return { rowCount: 1 };
      }
      if (["BEGIN", "COMMIT", "ROLLBACK"].includes(sql)) {
        events.push(sql.toLowerCase());
        return;
      }
      if (sql.includes("FROM game_admins")) {
        assert.match(sql, /FOR UPDATE/);
        assert.deepEqual(args, [admin.admin_id]);
        events.push("admin");
        return { rows: [{ ...admin, per_grant_limit: "100", daily_grant_limit: "500" }] };
      }
      if (sql.includes("contact_phone, contact_email, contact_version")) {
        assert.match(sql, /FOR UPDATE/);
        assert.deepEqual(args, [input.player_id]);
        events.push("contacts");
        return { rows: [{
          player_id: input.player_id, display_name: "小熊", status: "active",
          contact_phone: "+12025550176", contact_email: null, contact_version: "2",
        }] };
      }
      if (sql.includes("JOIN game_point_accounts")) {
        assert.match(sql, /FOR UPDATE/);
        assert.deepEqual(args, [input.player_id]);
        events.push("account");
        return { rows: [{ player_id: input.player_id, status: "active", balance: String(state.balance) }] };
      }
      if (sql.includes("FROM game_operations")) {
        if (sql.includes("request_key")) {
          assert.deepEqual(args, [admin.admin_id, input.request_key]);
          return { rows: state.prior };
        }
        assert.match(sql, /'admin_deduct' THEN -points_delta/);
        return { rows: [{ granted: "10", deducted: "20" }] };
      }
      if (sql.startsWith("INSERT INTO game_operations")) {
        assert.match(sql, /reason, internal_note, status, result_json/);
        assert.equal(sql.match(/\$\d+/g).length, args.length);
        events.push("operation");
        state.operation = args;
      } else if (sql.startsWith("UPDATE game_point_accounts")) {
        assert.match(sql, /SET balance = \$1/);
        events.push("balance");
        state.update = args;
      } else if (sql.startsWith("INSERT INTO game_point_ledger")) {
        events.push("ledger");
        state.ledger = args;
        if (state.failLedger) throw new Error("ledger failed");
      } else assert.fail("未预期的 SQL " + sql);
    },
  };
  t.mock.method(pg, "Pool", function () { return { connect: async () => conn }; });
  const repo = createPostgresRepository({});
  return {
    events, state,
    contacts: patch => updatePlayerContacts(repo, admin, input.player_id, patch),
    profile: patch => updatePlayerProfile(repo, admin, input.player_id, {
      expected_display_name: "小熊", expected_status: "active", display_name: "新昵称", contacts: patch,
    }),
    deduct: () => deductPoints(repo, admin, input),
    grant: extra => grantPoints(repo, admin, { ...input, ...extra }),
  };
}

test("PostgreSQL 删除账号只用 GM 事务，先锁定玩家再按依赖顺序删除并返回行数", async () => {
  const deleted = [];
  const conn = {
    async query(sql, args) {
      assert.deepEqual(args, [input.player_id]);
      if (sql.startsWith("SELECT ")) {
        assert.match(sql, /FROM game_players\s+WHERE player_id = \$1\s+LIMIT 1 FOR UPDATE/);
        return { rows: [{ player_id: input.player_id, display_name: "小熊" }] };
      }
      const [, table] = /^DELETE FROM (game_\w+) WHERE player_id = \$1$/.exec(sql);
      deleted.push(table);
      return { rowCount: table === "game_inventory" ? 3 : 1 };
    },
  };
  const repo = createAdminPostgres({ withGmTx: run => run(conn) });
  const result = await repo.deletePlayer(input.player_id);
  assert.deepEqual(deleted, [
    "game_point_ledger", "game_asset_ledger", "game_operations", "game_sessions",
    "game_inventory", "game_point_accounts", "game_player_identities", "game_players",
  ]);
  assert.equal(result.deleted.game_inventory, 3);
  assert.equal(result.deleted.game_players, 1);
});

test("PostgreSQL 合并编辑只写一次，重复绑定时整笔回滚", async t => {
  const { events, state, profile } = fixture(t);
  const patch = { expected_version: 2, phone: null, email: "New@Example.com" };
  state.contactError = Object.assign(new Error(), {
    code: "23505", constraint: "uq_player_contact_email", detail: "Key (contact_email)=(new@example.com) already exists.",
  });
  await assert.rejects(profile(patch), { status: 409, code: "EMAIL_IN_USE" });
  assert.deepEqual(events.splice(0), ["begin", "admin", "contacts", "saveContacts", "rollback", "release"]);
  state.contactError = null;
  const saved = await profile(patch);
  assert.deepEqual(events, ["begin", "admin", "contacts", "saveContacts", "commit", "release"]);
  assert.deepEqual(state.contactUpdate, [null, "new@example.com", 3, "新昵称", "active", input.player_id]);
  assert.equal(saved.display_name, "新昵称");
  assert.deepEqual(saved.contacts, { phone: null, email: "n***@example.com", version: 3 });
});

test("PostgreSQL 代绑锁定管理员和玩家，保留未传字段且只返回脱敏信息", async t => {
  const { events, state, contacts } = fixture(t);
  const result = await contacts({ expected_version: 2, email: "Toy@Example.com" });
  assert.deepEqual(events, ["begin", "admin", "contacts", "saveContacts", "commit", "release"]);
  assert.deepEqual(state.contactUpdate, ["+12025550176", "toy@example.com", 3, input.player_id]);
  assert.deepEqual(result.contacts, { phone: "+****0176", email: "t***@example.com", version: 3 });
});

test("PostgreSQL 联系方式版本和唯一键冲突均回滚，不回显冲突值", async t => {
  const { events, state, contacts } = fixture(t);
  const email = "uq_player_contact_phone@example.org";
  await assert.rejects(contacts({ expected_version: 1, email }), { status: 409, code: "CONTACTS_CHANGED" });
  assert.deepEqual(events.splice(0), ["begin", "admin", "contacts", "rollback", "release"]);
  state.contactError = Object.assign(new Error(), {
    code: "23505", constraint: "uq_player_contact_email", detail: `Key (contact_email)=(${email}) already exists.`,
  });
  await assert.rejects(contacts({ expected_version: 2, email }), {
    status: 409, code: "EMAIL_IN_USE", message: "该邮箱已绑定其他玩家",
  });
  assert.deepEqual(events, ["begin", "admin", "contacts", "saveContacts", "rollback", "release"]);
});

test("PostgreSQL 发放写正数流水，只增加发放用量", async t => {
  const { state, grant } = fixture(t);
  const result = await grant({ internal_note: "  工单 123  " });
  assert.deepEqual(state.operation.slice(5, 7), ["admin_grant", 60]);
  assert.deepEqual(state.operation.slice(8, 10), [input.reason, "工单 123"]);
  assert.deepEqual(JSON.parse(state.operation[10]), result);
  assert.deepEqual(state.update, [160, input.player_id]);
  assert.deepEqual(state.ledger.slice(0, 5), [result.operation_id, input.player_id, 60, "100", 160]);
  assert.equal(result.admin_daily_granted, 70);
  assert.equal(result.admin_daily_deducted, 20);
  state.prior = [{ request_hash: state.operation[3], result_json: JSON.parse(state.operation[10]) }];
  assert.deepEqual(await grant({ internal_note: "工单 123" }), result);
  await assert.rejects(grant(), { status: 409, code: "REQUEST_KEY_REUSED" });
});

test("PostgreSQL 扣除在持锁事务内写负数流水和最终余额，重试返回原收据", async t => {
  const { events, state, deduct } = fixture(t);
  const result = await deduct();
  assert.deepEqual(events.splice(0), ["begin", "admin", "account", "operation", "balance", "ledger", "commit", "release"]);
  assert.deepEqual(state.operation.slice(4, 9), [input.player_id, "admin_deduct", -60, admin.admin_id, input.reason]);
  assert.deepEqual(state.update, [40, input.player_id]);
  assert.deepEqual(state.ledger.slice(0, 5), [result.operation_id, input.player_id, -60, "100", 40]);
  assert.equal(result.admin_daily_granted, 10);
  assert.equal(result.admin_daily_deducted, 80);
  assert.equal(state.operation[9], "");
  state.prior = [{ request_hash: state.operation[3], result_json: JSON.parse(state.operation[10]) }];
  state.balance = 40;
  assert.deepEqual(await deduct(), result);
  assert.deepEqual(events, ["begin", "admin", "commit", "release"]);
});

test("PostgreSQL 余额不足时不写入，流水写入失败时回滚扣除", async t => {
  const { events, state, deduct } = fixture(t);
  state.balance = 59;
  await assert.rejects(deduct(), { status: 409, code: "INSUFFICIENT_POINTS" });
  assert.deepEqual(events.splice(0), ["begin", "admin", "account", "rollback", "release"]);
  state.balance = 100;
  state.failLedger = true;
  await assert.rejects(deduct(), /ledger failed/);
  assert.deepEqual(events, ["begin", "admin", "account", "operation", "balance", "ledger", "rollback", "release"]);
});

test("PostgreSQL 可重放旧发放收据，同编号不能改为扣除", async t => {
  const { events, state, grant, deduct } = fixture(t);
  const { player_id, points, reason } = input;
  const legacy = { operation_id: "legacy", player_id, points, balance_after: 160 };
  state.prior = [{
    request_hash: requestHash({ admin_id: admin.admin_id, player_id, points, reason }),
    result_json: legacy,
  }];
  assert.deepEqual(await grant(), legacy);
  await assert.rejects(deduct(), { status: 409, code: "REQUEST_KEY_REUSED" });
  assert.deepEqual(events, ["begin", "admin", "commit", "release", "begin", "admin", "rollback", "release"]);
  assert.deepEqual(await grant({ internal_note: "   " }), legacy);
  await assert.rejects(grant({ internal_note: "新备注" }), { status: 409, code: "REQUEST_KEY_REUSED" });
});

test("PostgreSQL 管理列表与详情按账号及操作编号关联积分流水，历史未分类原因仅作内部备注", async t => {
  const entries = [
    { kind: "admin_deduct", points_delta: "-25", reason: "规则调整", internal_note: "工单编号",
      balance_before: "25", balance_after: "0" },
    { kind: "admin_grant", points_delta: "25", reason: "旧内部说明", internal_note: null,
      balance_before: null, balance_after: null },
  ];
  const pool = {
    async query(sql, args) {
      assert.equal(args[0], input.player_id);
      if (sql.includes("FROM game_players p")) return { rows: [{ player_id: input.player_id, balance: "0", contact_version: "4" }] };
      if (sql.includes("FROM game_point_ledger")) {
        assert.match(sql, /l.ledger_id, l.operation_id, l.delta/);
        assert.match(sql, /LEFT JOIN game_operations o ON o.operation_id = l.operation_id AND o.player_id = l.player_id/);
        assert.match(sql, /WHERE l.player_id = .*\s+ORDER BY l.ledger_id DESC\s+LIMIT 20/);
        assert.match(sql, /o.kind, o.points_delta, o.admin_id, o.reason, o.internal_note, o.status/);
        return { rows: [
          { ...entries[0], operation_id: "large", ledger_id: "9007199254740993", delta: "-25", admin_id: "operator", status: "completed" },
          { ...entries[0], operation_id: "deduct", ledger_id: "5", delta: "-25", admin_id: "operator", status: "completed" },
          { operation_id: "missing", ledger_id: "4", delta: "25", balance_before: "0", balance_after: "25",
            kind: null, points_delta: null, admin_id: null, status: null, reason: null, internal_note: null },
        ] };
      }
      if (sql.includes("AS daily_awarded")) return { rows: [{ daily_awarded: "0" }] };
      assert.match(sql, /o.reason, o.internal_note/);
      assert.match(sql, /LEFT JOIN game_point_ledger l ON l.operation_id = o.operation_id AND l.player_id = o.player_id/);
      assert.match(sql, /l.balance_before, l.balance_after/);
      return { rows: entries };
    },
  };
  t.mock.method(pg, "Pool", function () { return pool; });
  const repo = createPostgresRepository({});
  const detail = await repo.getPlayerDetail(input.player_id, new Date(), new Date(), true);
  assert.equal(detail.contacts.version, 4);
  assert.equal(detail.balance, 0);
  assert.equal(detail.daily_awarded, 0);
  assert.deepEqual(detail.recent_ledger.map(row => [
    row.ledger_id, row.operation_id, row.delta, row.points_delta, row.balance_before, row.balance_after,
    row.kind, row.status, row.admin_id, row.reason, row.internal_note,
  ]), [
    ["9007199254740993", "large", -25, -25, 25, 0, "admin_deduct", "completed", "operator", "规则调整", "工单编号"],
    [5, "deduct", -25, -25, 25, 0, "admin_deduct", "completed", "operator", "规则调整", "工单编号"],
    [4, "missing", 25, 25, 0, 25, null, null, null, "", ""],
  ]);
  for (const items of [detail.recent_operations, await repo.listOperations(20, input.player_id)]) {
    assert.deepEqual(items.map(row => [row.reason, row.internal_note, row.balance_before, row.balance_after]), [
      ["规则调整", "工单编号", 25, 0], ["", "旧内部说明", null, null],
    ]);
  }
});
