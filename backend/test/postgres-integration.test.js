const { test } = require("node:test");
const assert = require("node:assert/strict");
const { createHash, randomBytes, randomUUID } = require("node:crypto");
const { readFileSync } = require("node:fs");
const { createPostgresRepository } = require("../src/repositories/postgres");
const { grantPoints, deductPoints, getPlayerDetail } = require("../src/admin/service");
const { updatePlayerContacts } = require("../src/admin/players");
const { guestSubject, GUEST_ISSUER } = require("../src/modules/account/binding");
const { openPool, drawRequest } = require("../src/modules/wish/service");

// 仅在已初始化并导入 dev-admin 和资源目录的独立测试库运行。配置路径相对于当前工作目录。
const configPath = process.env.TRENDY_PG_TEST_CONFIG;
const localDev = process.argv.includes("--local-dev");

function readTestConfig() {
  let config;
  if (localDev) {
    config = require("../src/config");
    if (config.nodeEnv !== "development" || config.driver !== "postgres" ||
        !["127.0.0.1", "::1", "localhost"].includes(config.db.host) || config.db.database !== "game_dev") {
      throw new Error("test:postgres 只允许在回环地址的 development PostgreSQL game_dev 开发库运行");
    }
  } else {
    try {
      config = JSON.parse(readFileSync(configPath, "utf8").replace(/^\uFEFF/, ""));
    } catch {
      throw new Error("无法读取 TRENDY_PG_TEST_CONFIG 指定的 JSON 文件");
    }
  }
  const { db, gmDb } = config || {};
  if (!db?.host || !db.database || !db.user || !gmDb?.user || !gmDb.password) {
    throw new Error("请配置独立开发库和专用清理角色 GM_DB_USER、GM_DB_PASSWORD");
  }
  return { db, gmDb };
}

// 等待所有并发请求结束，即便某个失败，清理时也不会遗漏仍在提交的玩家。
async function concurrent(...requests) {
  const results = await Promise.allSettled(requests);
  const failed = results.find(row => row.status === "rejected");
  if (failed) throw failed.reason;
  return results.map(row => row.value);
}

test("本机 HTTP 与 PostgreSQL 直连，独立连接池复用账号和积分回执，玩家仅能看到公开原因", { skip: !localDev }, async () => {
  const { db, gmDb } = readTestConfig();
  const { createRepository } = require("../src/repositories");
  const { createApp } = require("../src/index");
  const password = randomBytes(32).toString("hex");
  // 临时进程仅监听回环地址。服务端复用 dev-admin 的数据库授权，不改动现有配置或登录密钥。
  const cfg = {
    db, gmDb, driver: "postgres", isProduction: true, nodeEnv: "production", devLoginEnabled: false,
    jwtSecret: randomBytes(32).toString("hex"), tokenTtlSeconds: 600,
    adminLogin: { username: "dev-admin", hash: createHash("sha256").update(password).digest() },
  };
  const repo = await createRepository(cfg);
  const server = createApp({ repo, cfg });
  await new Promise((resolve, reject) => server.once("error", reject).listen(0, "127.0.0.1", resolve));
  const origin = "http://127.0.0.1:" + server.address().port;
  async function request(path, token, body) {
    const response = await fetch(origin + path, {
      method: body ? "POST" : "GET",
      headers: { "Content-Type": "application/json", ...(token && { Authorization: "Bearer " + token }) },
      body: JSON.stringify(body),
    });
    const data = await response.json();
    assert.equal(response.status, 200, path + " " + (data.error?.code || ""));
    return data.data;
  }
  let playerId;
  try {
    assert.equal((await request("/readyz")).db, "ok");
    const admin = await request("/v1/auth/admin", null, { username: cfg.adminLogin.username, password });
    const guest = await request("/v1/auth/guest", null, {});
    playerId = guest.player.player_id;
    const grant = {
      player_id: playerId, request_key: randomUUID(), points: 9,
      reason: "活动奖励", internal_note: "内部工单" + randomUUID(),
    };
    const receipt = await request("/v1/admin/grants", admin.game_token, grant);
    // 重新创建连接池，确保回执与游客身份可由独立进程持久读取。
    const second = await createRepository(cfg);
    try {
      assert.equal((await second.getPlayerByIdentity(GUEST_ISSUER, guestSubject(guest.guest_key))).player_id, playerId);
      const actor = await second.getAdminByAuthUid(cfg.adminLogin.username);
      assert.deepEqual(await grantPoints(second, actor, grant), receipt);
    } finally {
      await second.close();
    }
    const history = await request("/v1/points/history", guest.game_token);
    assert.equal(history.balance, 9);
    assert.deepEqual(history.items.map(entry => entry.reason), [grant.reason]);
    assert.ok(!JSON.stringify(history).includes(grant.internal_note));
    assert.equal((await request("/v1/admin/players/" + playerId, admin.game_token)).recent_operations[0].internal_note,
      grant.internal_note);
  } finally {
    await new Promise(resolve => server.close(resolve));
    try {
      if (playerId) await repo.deletePlayer(playerId);
    } finally {
      await repo.close();
    }
  }
});

test("真实 PostgreSQL 并发建号、积分、祈愿、绑定及 GM 清理", { skip: !localDev && !configPath }, async () => {
  const { db, gmDb } = readTestConfig();
  const { pool_id, pool_version, cost_id, unit_cost } = openPool().info;
  const repo = createPostgresRepository(db, gmDb, { [cost_id]: unit_cost * 10 });
  const created = new Set();
  const runId = randomUUID();
  const guest = { issuer: GUEST_ISSUER, subject: guestSubject(randomUUID()) };
  async function create(identity) {
    const player = await repo.provisionPlayer(identity);
    if (player.is_new) created.add(player.player_id);
    return player;
  }

  try {
    const admin = await repo.getAdminByAuthUid("dev-admin");
    assert.equal(admin?.role, "owner", "测试库须先导入 dev-admin");
    const [player, retry, other] = await concurrent(
      create(guest), create(guest), create({ ...guest, subject: guestSubject(randomUUID()) })
    );
    const { player_id } = player;
    assert.equal(retry.player_id, player_id);
    assert.notEqual(retry.is_new, player.is_new);
    assert.equal(created.size, 2);
    assert.ok(created.has(player_id) && created.has(other.player_id));
    const identity = { ...guest, playerId: player_id };
    assert.deepEqual(player.inventory, retry.inventory);

    const contact = { expected_version: 0, email: runId + "@example.org" };
    const updated = await updatePlayerContacts(repo, admin, player_id, contact);
    assert.equal(updated.contacts.version, 1);
    await assert.rejects(updatePlayerContacts(repo, admin, other.player_id, contact), { code: "EMAIL_IN_USE" });

    const grant = { player_id, points: 15, request_key: runId, reason: "活动奖励", internal_note: "内部工单" };
    const [first, duplicate] = await concurrent(grantPoints(repo, admin, grant), grantPoints(repo, admin, grant));
    assert.deepEqual(duplicate, first);
    assert.equal(first.balance_after, 15);
    await assert.rejects(grantPoints(repo, admin, { ...grant, internal_note: "变更备注" }), { code: "REQUEST_KEY_REUSED" });
    await grantPoints(repo, admin, { ...grant, player_id: other.player_id, request_key: runId + "-other", reason: "其他玩家" });
    const deductions = await Promise.allSettled([1, 2].map(i => deductPoints(repo, admin, {
      player_id, points: 10, request_key: runId + "-deduct-" + i, reason: "撤销奖励",
    })));
    assert.equal(deductions.filter(row => row.status === "fulfilled").length, 1);
    assert.equal(deductions.find(row => row.status === "rejected").reason.code, "INSUFFICIENT_POINTS");

    const latest = await repo.pointsHistory(identity, { limit: 1, before: "18446744073709551615" });
    assert.equal(latest.balance, 5);
    assert.equal(latest.next_before, latest.items[0].ledger_id);
    assert.match(latest.next_before, /^[1-9]\d*$/);
    const older = await repo.pointsHistory(identity, { limit: 1, before: latest.next_before });
    assert.equal(older.next_before, null);
    const history = [...latest.items, ...older.items];
    assert.deepEqual(history.map(row => [row.delta, row.reason]), [[-10, "撤销奖励"], [15, "活动奖励"]]);
    for (const row of history) {
      assert.deepEqual(Object.keys(row).sort(), ["balance_after", "balance_before", "created_at", "delta", "ledger_id", "reason"]);
    }
    const detail = await getPlayerDetail(repo, player_id, admin);
    assert.equal(typeof history[0].ledger_id, "string");
    const id = Number(history[0].ledger_id);
    assert.equal(detail.recent_ledger[0].ledger_id, Number.isSafeInteger(id) ? id : history[0].ledger_id);
    assert.equal(detail.recent_ledger[1].internal_note, "内部工单");
    assert.equal(detail.contacts.version, 1);
    assert.equal((await repo.searchPlayers(player_id))[0].balance, 5);
    assert.equal((await repo.listOperations(10, player_id)).length, 2);

    const request = drawRequest({ count: 10, pool_id, pool_version, request_key: runId });
    const [draw, replay] = await concurrent(repo.drawWish(identity, request), repo.drawWish(identity, request));
    assert.deepEqual(draw, replay);
    assert.equal(draw.result.cost_after, 0);
    assert.equal(draw.result.rewards.length, 10);
    const wishes = await repo.wishHistory(identity, { poolId: pool_id, requestKey: runId, limit: 1 });
    assert.deepEqual(wishes.items, [draw.result]);
    assert.equal(wishes.pity_after, draw.result.pity_after);
    const assets = await repo.inventoryHistory(identity);
    assert.deepEqual(assets.items.map(row => row.reason), ["wish", "player_init"]);
    assert.equal(assets.items[0].changes[0].delta, -10 * unit_cost);

    const platform = { issuer: "wechat:pg-test", subject: runId };
    const bound = await repo.bindGuestIdentity({ ...platform, guestSubject: guest.subject });
    assert.equal(bound.player_id, player_id);
    assert.equal(bound.balance, 5);
    assert.deepEqual(bound.inventory, draw.inventory);
    await assert.rejects(repo.getInventory(identity), { code: "GUEST_ALREADY_BOUND" });
    const { deleted } = await repo.deletePlayer(player_id);
    created.delete(player_id);
    assert.equal(deleted.game_point_ledger, 2);
    assert.equal(deleted.game_asset_ledger, 2);
    assert.equal(deleted.game_operations, 3);
    assert.equal(deleted.game_player_identities, 2);
    assert.equal(await repo.getPlayerByIdentity(platform.issuer, platform.subject), null);
  } finally {
    try {
      await concurrent(...Array.from(created, id => repo.deletePlayer(id)));
    } finally {
      await repo.close();
    }
  }
});
