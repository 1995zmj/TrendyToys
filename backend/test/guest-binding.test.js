process.env.NODE_ENV = "test";
process.env.DB_DRIVER = "memory";

const { test } = require("node:test");
const assert = require("node:assert/strict");
const { createApp } = require("../src/index");
const { createMemoryRepository } = require("../src/repositories/memory");
const { createPostgresRepository } = require("../src/repositories/postgres");
const { signGameToken, verifyGameToken } = require("../src/lib/jwt");

// 每个用例独立建库。各平台的 mock 将不同临时 code 映射到同一稳定身份。
async function setup(t, initialInventory) {
  const repo = createMemoryRepository(initialInventory);
  const cfg = {
    jwtSecret: "guest-binding-test-only", tokenTtlSeconds: 3600,
    wechat: { appId: "wx-test", mock: true },
    douyin: { appId: "tt-test", mock: true },
    gmSelfDeleteEnabled: true,
  };
  const server = createApp({ repo, cfg });
  await new Promise(resolve => server.listen(0, "127.0.0.1", resolve));
  t.after(async () => {
    await new Promise(resolve => server.close(resolve));
    await repo.close();
  });
  const post = async (path, body = {}, token) => {
    const response = await fetch(`http://127.0.0.1:${server.address().port}/v1/${path}`, {
      method: "POST",
      headers: { "Content-Type": "application/json", ...(token && { Authorization: "Bearer " + token }) },
      body: JSON.stringify(body),
    });
    return { status: response.status, ...await response.json() };
  };
  const guest = (await post("auth/guest")).data;
  return { repo, cfg, post, guest };
}

test("首次建号按服务端配置发库存，复登和绑定不按新配置补发或覆盖", async t => {
  const initial = { coin: 600, energy: 20, char001001: 1 };
  const config = { ...initial };
  const { repo, guest, post } = await setup(t, config);
  assert.deepEqual(guest.player.inventory, initial);
  assert.equal((await repo.getPlayerDetail(guest.player.player_id)).balance, 0);

  config.coin = 30;
  config.packs = 4;
  const resumed = await post("auth/guest", { guest_key: guest.guest_key });
  assert.deepEqual(resumed.data.player.inventory, initial);
  const bound = await post("auth/bind/wechat", { code: "bind-code" }, guest.game_token);
  assert.deepEqual(bound.data.player.inventory, initial);
  const restored = await post("auth/wechat", { code: "again-code" });
  assert.deepEqual(restored.data.player.inventory, initial);
  const other = await post("auth/douyin", { code: "new-code", inventory: { gem: 9999 } });
  assert.equal(other.data.player.is_new, true);
  assert.deepEqual(other.data.player.inventory, config);
  assert.equal((await repo.deletePlayer(guest.player.player_id)).deleted.game_inventory, 3);
});

test("空配置不发放，首次平台登录和重登均返回空库存", async t => {
  const { guest, post } = await setup(t, {});
  assert.deepEqual(guest.player.inventory, {});
  for (const platform of ["wechat", "douyin"]) {
    for (const code of ["init-code", "again-code"]) {
      const { data } = await post("auth/" + platform, { code });
      assert.deepEqual(data.player.inventory, {});
    }
  }
});

test("PostgreSQL 建号在同一事务批量写库存，缺目录时回滚，重登只读库存", async t => {
  const pg = require("pg");
  const events = [];
  let batch, existing, missingItem;
  const conn = {
    release: () => events.push("release"),
    async query(sql, values) {
      if (["BEGIN", "COMMIT", "ROLLBACK"].includes(sql)) {
        events.push(sql.toLowerCase());
        return;
      }
      if (sql.startsWith("SELECT ")) return { rows: existing ? [existing] : [] };
      const table = /INSERT INTO (\w+)/.exec(sql)[1];
      events.push(table);
      if (table === "game_inventory") {
        assert.match(sql, /unnest\(\$2::varchar\[\], \$3::bigint\[\]\)/);
        batch = values[1].map((item, i) => [values[0], item, values[2][i]]);
        if (missingItem) throw Object.assign(new Error(), { code: "23503" });
      }
    },
  };
  t.mock.method(pg, "Pool", function () { return { connect: async () => conn }; });
  const config = { coin: 30, char001001: 1 };
  const repo = createPostgresRepository({}, {}, config);
  const identity = { issuer: "wechat:test", subject: "same-id" };
  const created = await repo.provisionPlayer(identity);
  const creation = ["begin", "game_players", "game_player_identities", "game_point_accounts"];
  assert.deepEqual(events.splice(0), [...creation, "game_inventory", "game_asset_ledger", "commit", "release"]);
  assert.deepEqual(batch, [
    [created.player_id, "resource.coin", 30],
    [created.player_id, "resource.char001001", 1],
  ]);
  assert.deepEqual(created.inventory, config);

  missingItem = true;
  await assert.rejects(repo.provisionPlayer({ ...identity, subject: "new-id" }),
    { status: 503, code: "INITIAL_INVENTORY_UNAVAILABLE" });
  assert.deepEqual(events.splice(0), [...creation, "game_inventory", "rollback", "release"]);
  const empty = await createPostgresRepository({}, {}, {}).provisionPlayer(identity);
  assert.deepEqual(empty.inventory, {});
  assert.deepEqual(events.splice(0), [...creation, "commit", "release"]);
  existing = { ...created, inventory: { coin: 2 }, balance: "0" };
  assert.deepEqual((await repo.provisionPlayer(identity)).inventory, { coin: 2 });
  existing.inventory = null;
  assert.deepEqual((await repo.provisionPlayer(identity)).inventory, {});
  assert.deepEqual(events, ["begin", "commit", "release", "begin", "commit", "release"]);
});

test("PostgreSQL 并发建号冲突先回滚再读已建账号，绑定冲突只返回业务错误", async t => {
  const pg = require("pg");
  const identity = { issuer: "wechat:test", subject: "same-id" };
  const events = [];
  const conn = {
    release: () => events.push("release"),
    async query(sql) {
      if (sql === "BEGIN" || sql === "ROLLBACK") return events.push(sql);
      if (sql.includes("FOR UPDATE")) return { rows: [{ player_id: "guest", status: "active" }] };
      if (sql.startsWith("SELECT ")) return { rows: [] };
      if (sql.startsWith("INSERT INTO game_players")) return { rowCount: 1 };
      assert.match(sql, /^INSERT INTO game_player_identities/);
      throw Object.assign(new Error(), { code: "23505", constraint: "game_player_identities_pkey" });
    },
  };
  const pool = {
    connect: async () => conn,
    async query(sql, args) {
      events.push("lookup");
      assert.match(sql, /jsonb_object_agg/);
      assert.deepEqual(args, ["guest:device", identity.issuer, identity.subject]);
      return { rows: [{ player_id: "first", status: "active", balance: "4294967295", inventory: { coin: 5 } }] };
    },
  };
  t.mock.method(pg, "Pool", function () { return pool; });
  const repo = createPostgresRepository({}, {}, {});
  const player = await repo.provisionPlayer(identity);
  assert.deepEqual(events.splice(0), ["BEGIN", "ROLLBACK", "release", "lookup"]);
  assert.equal(player.is_new, false);
  assert.equal(player.player_id, "first");
  assert.equal(player.balance, 4294967295);
  assert.deepEqual(player.inventory, { coin: 5 });
  await assert.rejects(repo.bindGuestIdentity({ ...identity, guestSubject: "other" }),
    { status: 409, code: "PLATFORM_ALREADY_BOUND" });
  assert.deepEqual(events, ["BEGIN", "ROLLBACK", "release"]);
});

for (const platform of ["wechat", "douyin"]) {
  test(`${platform} 绑定保留原玩家、积分和流水，新设备用平台重登，旧游客不能继续操作`, async t => {
    const { repo, cfg, post, guest } = await setup(t);
    const grant = await post("gm/self/points", { points: 75 }, guest.game_token);
    assert.equal(grant.data.balance_after, 75);
    const before = await repo.getPlayerDetail(guest.player.player_id);
    const count = (await repo.searchPlayers("")).length;
    const path = "auth/bind/" + platform;
    const bind = await post(path, { code: "bind-code" }, guest.game_token);
    assert.equal(bind.status, 200);
    assert.deepEqual(bind.data.player, { ...guest.player, balance: 75, is_new: false });
    assert.equal(bind.data.platform, platform);
    assert.equal(bind.data.guest_key, undefined);
    assert.equal(bind.data.openid, undefined);
    const token = verifyGameToken(bind.data.game_token, cfg.jwtSecret);
    assert.equal(token.idp, platform + ":" + cfg[platform].appId);
    assert.equal(token.platform, platform);
    assert.equal((await repo.getPlayerByIdentity(token.idp, token.sub)).balance, 75);

    // 模拟服务器已提交，但首次回包丢失。新授权码只允许确认原绑定。
    const retry = await post(path, { code: "retry-code" }, guest.game_token);
    assert.deepEqual(retry.data.player, bind.data.player);
    const login = await post("auth/" + platform, { code: "device-b", nickname: "新昵称" });
    assert.deepEqual(login.data.player, bind.data.player);
    for (const result of [
      await post("auth/guest", { guest_key: guest.guest_key }),
      await post("gm/self/delete", {}, guest.game_token),
      await post("gm/self/points", { points: 100 }, guest.game_token),
    ]) {
      assert.equal(result.status, 401);
      assert.equal(result.error.code, "GUEST_ALREADY_BOUND");
    }
    assert.equal((await repo.searchPlayers("")).length, count);
    assert.deepEqual(await repo.getPlayerDetail(guest.player.player_id), before);
    const updated = await post("gm/self/points", { points: 1 }, login.data.game_token);
    assert.equal(updated.data.balance_after, 76);
  });
}

test("已有平台角色不会被游客覆盖，游客仍可续登并改选其他平台", async t => {
  const { post, guest } = await setup(t);
  const other = (await post("auth/wechat", { code: "other-user" })).data;
  const result = await post("auth/bind/wechat", { code: "conflict" }, guest.game_token);
  assert.equal(result.status, 409);
  assert.equal(result.error.code, "PLATFORM_ALREADY_BOUND");
  assert.equal(result.data, undefined);
  const again = await post("auth/wechat", { code: "same-user" });
  assert.equal(again.data.player.player_id, other.player.player_id);
  const resumed = await post("auth/guest", { guest_key: guest.guest_key });
  assert.equal(resumed.data.player.player_id, guest.player.player_id);
  const ok = await post("auth/bind/douyin", { code: "tt-code" }, resumed.data.game_token);
  assert.equal(ok.data.player.player_id, guest.player.player_id);
});

test("旧角色被删除后，旧平台令牌无法操作后来绑定的新角色", async t => {
  const { post, guest, repo } = await setup(t);
  const old = (await post("auth/wechat", { code: "old-player" })).data;
  await repo.deletePlayer(old.player.player_id);
  const bound = await post("auth/bind/wechat", { code: "new-player" }, guest.game_token);
  assert.equal(bound.data.player.player_id, guest.player.player_id);
  assert.equal((await post("gm/self/delete", {}, old.game_token)).status, 401);
  assert.equal((await post("gm/self/points", { points: 1 }, bound.data.game_token)).status, 200);
});

test("同一游客并发绑定两个平台只成功一次，不能换成同平台的另一个账号", async t => {
  const { post, guest, repo, cfg } = await setup(t);
  const results = await Promise.all(["wechat", "douyin"].map(platform =>
    post("auth/bind/" + platform, { code: "new-code" }, guest.game_token)));
  assert.deepEqual(results.map(r => r.status).sort(), [200, 409]);
  assert.equal(results.find(r => r.status === 409).error.code, "GUEST_ALREADY_BOUND");
  const { platform } = results.find(r => r.status === 200).data;
  const { sub } = verifyGameToken(guest.game_token, cfg.jwtSecret);
  const issuer = platform + ":" + cfg[platform].appId;
  await assert.rejects(repo.bindGuestIdentity({ guestSubject: sub, issuer, subject: "other-account" }),
    { code: "GUEST_ALREADY_BOUND" });
  assert.equal(await repo.getPlayerByIdentity(issuer, "other-account"), null);
});

test("并发绑定只允许一个游客成为同一平台身份的主人，旧令牌不能改绑", async t => {
  const { post, guest } = await setup(t);
  const guests = [guest, (await post("auth/guest")).data];
  const results = await Promise.all(guests.map((g, i) =>
    post("auth/bind/wechat", { code: "race-code-" + i }, g.game_token)));
  const winner = results.findIndex(r => r.status === 200);
  assert.notEqual(winner, -1);
  assert.equal(results[1 - winner].error.code, "PLATFORM_ALREADY_BOUND");
  const login = await post("auth/wechat", { code: "owner-code" });
  assert.equal(login.data.player.player_id, guests[winner].player.player_id);
  const second = await post("auth/bind/douyin", { code: "another" }, guests[winner].game_token);
  assert.equal(second.status, 409);
  assert.equal(second.error.code, "GUEST_ALREADY_BOUND");
  const loser = await post("auth/guest", { guest_key: guests[1 - winner].guest_key });
  assert.equal(loser.data.player.player_id, guests[1 - winner].player.player_id);
});

test("绑定只接受有效游客令牌和非匿名平台登录码，不接受客户端指定的玩家或身份", async t => {
  const { repo, cfg, post, guest } = await setup(t);
  const path = "auth/bind/wechat";
  const code = "mock-code";
  const { sub } = verifyGameToken(guest.game_token, cfg.jwtSecret);
  const expired = signGameToken({ idp: "guest:device", sub, platform: "guest", secret: cfg.jwtSecret, ttlSeconds: -1 });
  for (const token of [undefined, "bad-token", expired.token]) {
    assert.equal((await post(path, { code }, token)).status, 401);
  }
  const other = await post("auth/douyin", { code });
  assert.equal((await post(path, { code }, other.data.game_token)).error.code, "GUEST_REQUIRED");
  for (const body of [{}, { code: "x" }, { code: [code] }, { code, player_id: "forged" }, { code, openid: "fake" }]) {
    assert.equal((await post(path, body, guest.game_token)).status, 400);
  }
  const anonymous = await post("auth/bind/douyin", { anonymous_code: "anon" }, guest.game_token);
  assert.equal(anonymous.status, 400);
  cfg.wechat.mock = false;
  assert.equal((await post(path, { code }, guest.game_token)).status, 503);
  cfg.wechat.mock = true;
  assert.equal((await post("auth/guest", { guest_key: guest.guest_key })).status, 200);
  await repo.deletePlayer(guest.player.player_id);
  assert.equal((await post(path, { code }, guest.game_token)).error.code, "GUEST_CREDENTIAL_INVALID");
  assert.equal((await post("auth/wechat", { code })).data.player.is_new, true);
});
