process.env.NODE_ENV = "test";
process.env.DB_DRIVER = "memory";

const { test } = require("node:test");
const assert = require("node:assert/strict");
const { randomUUID } = require("node:crypto");
const { createApp } = require("../src/index");
const { createMemoryRepository } = require("../src/repositories/memory");
const { loadInitialInventory } = require("../src/lib/playerInit");

async function fixture(t, role = "owner") {
  const repo = createMemoryRepository();
  if (role === "operator") (await repo.getAdminByAuthUid("dev-admin")).role = role;
  const cfg = { jwtSecret: "admin-test-only", tokenTtlSeconds: 3600, devLoginEnabled: true };
  const server = createApp({ repo, cfg });
  await new Promise(resolve => server.listen(0, "127.0.0.1", resolve));
  t.after(async () => {
    await new Promise(resolve => server.close(resolve));
    await repo.close();
  });

  let token;
  async function request(path, body, status = 200, code) {
    const headers = { "Content-Type": "application/json" };
    if (path.startsWith("admin/")) headers.Authorization = "Bearer " + token;
    const res = await fetch(`http://127.0.0.1:${server.address().port}/v1/${path}`, {
      method: body ? "POST" : "GET", headers, body: JSON.stringify(body),
    });
    const json = await res.json();
    assert.equal(res.status, status, path + " " + (json.error?.code ?? ""));
    assert.equal(json.ok, status === 200);
    if (path === players && body && json.ok) assert.equal(res.headers.get("cache-control"), "no-store");
    if (code) assert.equal(json.error.code, code);
    return json.data;
  }
  request.login = async subject => {
    token = (await request("auth/dev", { subject })).game_token;
  };
  await request.login(role === "viewer" ? "dev-viewer" : "dev-admin");
  return request;
}

const players = "admin/players";
const create = (display_name = "小熊") => ({ display_name, request_key: randomUUID() });
const edit = (player, changes) => ({
  expected_display_name: player.display_name, expected_status: player.status,
  display_name: player.display_name, ...changes,
});

test("后台创建游客可登录，重试只建一人，列表和详情不泄露凭证", async t => {
  const request = await fixture(t);
  const body = create("  小熊  ");
  const player = await request(players, body);
  assert.equal(player.display_name, "小熊");
  assert.equal(player.status, "active");
  assert.equal(player.balance, 0);
  assert.match(player.guest_key, /^[a-f0-9]{64}$/);
  const retry = await request(players, body);
  assert.equal(retry.player_id, player.player_id);
  assert.equal(retry.guest_key, player.guest_key);
  await request(players, { ...body, display_name: "另一人" }, 409, "REQUEST_KEY_REUSED");

  const { items } = await request(players + "?q=" + encodeURIComponent("小熊"));
  assert.deepEqual(items.map(p => p.player_id), [player.player_id]);
  const detail = await request(`${players}/${player.player_id}`);
  for (const row of [items[0], detail]) assert.equal(Object.hasOwn(row, "guest_key"), false);
  const login = await request("auth/guest", { guest_key: player.guest_key });
  assert.equal(login.player.player_id, player.player_id);
  assert.equal(login.player.is_new, false);
  assert.deepEqual(login.player.inventory, loadInitialInventory());
});

test("所有者改名、封禁和解封不改变登录身份、库存和积分流水", async t => {
  const request = await fixture(t);
  const { player, guest_key } = await request("auth/guest", {});
  const { player_id } = player;
  const path = `${players}/${player_id}`;
  const before = await request("auth/guest", { guest_key });
  await request("admin/grants", { player_id, request_key: randomUUID(), points: 30, reason: "测试" });
  const detail = await request(path);
  const blocked = await request(path + "/profile", edit(player, { display_name: "  小猫 ", status: "blocked" }));
  assert.equal(blocked.display_name, "小猫");
  assert.equal(blocked.status, "blocked");
  assert.equal(Object.hasOwn(blocked, "guest_key"), false);
  await request("auth/guest", { guest_key }, 403, "PLAYER_BLOCKED");
  await request(path + "/profile", edit(blocked, { status: "active" }));
  const after = await request("auth/guest", { guest_key });
  assert.deepEqual(after.player, { ...before.player, display_name: "小猫", balance: 30 });
  const updated = await request(path);
  assert.equal(updated.balance, 30);
  assert.deepEqual(updated.recent_ledger, detail.recent_ledger);
});

test("运营可建号和改名，不能封禁，旧资料不能覆盖新资料", async t => {
  const request = await fixture(t, "operator");
  const fullName = "🐻".repeat(24);
  const player = await request(players, create(fullName));
  assert.equal(player.display_name, fullName);
  const path = `${players}/${player.player_id}/profile`;
  await request(path, edit(player, { status: "blocked" }), 403);
  const name = "猫";
  const renamed = await request(path, edit(player, { display_name: name }));
  assert.equal(renamed.display_name, name);
  assert.equal(renamed.status, "active");
  await request(path, edit(player, { display_name: "旧页面" }), 409, "PLAYER_CHANGED");
  await request(path, edit(renamed, { expected_status: "blocked", display_name: "冲突" }), 409, "PLAYER_CHANGED");
  const saved = await request(`${players}/${player.player_id}`);
  assert.equal(saved.display_name, name);
});

test("只读管理员不能建号或编辑", async t => {
  const request = await fixture(t, "viewer");
  const { items: [player] } = await request(players);
  await request(players, create(), 403);
  await request(`${players}/${player.player_id}/profile`, edit(player, { display_name: "越权" }), 403);
});

test("拒绝非法昵称、未知状态、额外字段和不存在的玩家", async t => {
  const request = await fixture(t);
  const { items: [player] } = await request(players);
  const path = `${players}/${player.player_id}/profile`;
  for (const change of [
    { display_name: "  " }, { display_name: "熊".repeat(25) }, { display_name: 1 },
    { display_name: "含\n换行" }, { balance: 123 }, { guest_key: "a".repeat(64) },
  ]) {
    await request(players, { ...create(), ...change }, 400);
    await request(path, edit(player, change), 400);
  }
  await request(players, { display_name: "缺少请求编号" }, 400);
  await request(path, { display_name: "缺少原始资料" }, 400);
  await request(path, edit(player, { status: "deleted" }), 400);
  await request(`${players}/${randomUUID()}/profile`, edit(player, { display_name: "小猫" }), 404);
});

const phone = "13812345678";
const email = "toy.owner@example.test";
const bindBoth = { expected_version: 0, phone, email };
const noContacts = { version: 0, phone: null, email: null };

test("运营绑定手机和邮箱后只返回脱敏信息，不影响游客登录、昵称和积分", async t => {
  const request = await fixture(t, "operator");
  const { player_id, guest_key, display_name } = await request(players, create());
  const path = `${players}/${player_id}`;
  await request("admin/grants", { player_id, request_key: randomUUID(), points: 25, reason: "测试" });
  assert.deepEqual((await request(path)).contacts, noContacts);
  const saved = await request(path + "/contacts", bindBoth);
  assert.equal(saved.player_id, player_id);
  assert.equal(saved.contacts.version, 1);
  assert.equal(saved.contacts.phone, "138****5678");
  assert.equal(saved.contacts.email, "t***@example.test");
  const detail = await request(path);
  assert.deepEqual(detail.contacts, saved.contacts);
  assert.equal(detail.balance, 25);
  const login = await request("auth/guest", { guest_key });
  assert.equal(login.player.player_id, player_id);
  assert.equal(login.player.display_name, display_name);
  const responses = JSON.stringify([saved, detail, await request(players), login]).toLowerCase();
  for (const raw of [phone, email]) assert.ok(!responses.includes(raw));

  await request.login("dev-viewer");
  assert.equal(Object.hasOwn(await request(path), "contacts"), false);
  await request(path + "/contacts", { expected_version: 1, phone: null }, 403);
});

test("联系方式唯一且冲突不部分写入，解绑和删除后可复用", async t => {
  const request = await fixture(t);
  const [a, b, c] = (await request(players)).items.map(p => `${players}/${p.player_id}`);
  const { contacts } = await request(a + "/contacts", bindBoth);
  await request(a + "/contacts", { expected_version: 0, email: null }, 409, "CONTACTS_CHANGED");
  await request(b + "/contacts", { expected_version: 0, phone: "+86 (138) 1234-5678" }, 409, "PHONE_IN_USE");
  await request(b + "/contacts", {
    expected_version: 0, phone: "13912345678", email: email.toUpperCase(),
  }, 409, "EMAIL_IN_USE");
  assert.deepEqual((await request(b)).contacts, noContacts);
  const partial = await request(a + "/contacts", { expected_version: 1, phone: null });
  assert.deepEqual(partial.contacts, { ...contacts, version: 2, phone: null });
  await request(b + "/contacts", { expected_version: 0, phone });
  await request(a + "/contacts", { expected_version: 2, email: null });
  await request(b + "/contacts", { expected_version: 1, email });
  const { player_id } = await request(b);
  await request(b + "/delete", { confirm_player_id: player_id });
  assert.deepEqual((await request(c + "/contacts", bindBoth)).contacts, contacts);
});

test("换绑国际手机号和邮箱释放旧值，提交等价写法不增加版本", async t => {
  const request = await fixture(t);
  const [a, b] = (await request(players)).items.map(p => `${players}/${p.player_id}/contacts`);
  await request(a, bindBoth);
  const patch = { expected_version: 1, phone: "+1 (202) 555-0182", email: "  Dev+Toy@Example.org  " };
  const saved = await request(a, patch);
  assert.deepEqual(saved.contacts, { version: 2, phone: "+****0182", email: "d***@example.org" });
  await request(a, patch, 409, "CONTACTS_CHANGED");
  const retry = await request(a, { expected_version: 2, email: "dev+toy@example.org", phone: "+12025550182" });
  assert.deepEqual(retry, saved);
  await request(b, bindBoth);
});

test("联系方式必须提供版本和有效字段，空串不能代替解绑", async t => {
  const request = await fixture(t);
  const { items: [player] } = await request(players);
  const path = `${players}/${player.player_id}`;
  for (const phone of ["", "123", 13812345678, "12812345678", "+86 1381234567", "+1234567890123456"]) {
    await request(path + "/contacts", { expected_version: 0, phone }, 400, "INVALID_PHONE");
  }
  for (const email of ["", "bad@", "a@@b.cn", "x..y@a.cn", "x@-a.cn", "x@y", "a".repeat(65) + "@a.cn"]) {
    await request(path + "/contacts", { expected_version: 0, phone, email }, 400, "INVALID_EMAIL");
  }
  for (const change of [{}, { phone, balance: 500 }, { phone, expected_version: undefined }, { email, expected_version: -1 }]) {
    await request(path + "/contacts", { expected_version: 0, ...change }, 400);
  }
  await request(`${players}/${randomUUID()}/contacts`, bindBoth, 404, "PLAYER_NOT_FOUND");
  assert.deepEqual((await request(path)).contacts, noContacts);
});

test("合并保存昵称、状态和联系方式，单独修改时保留其他字段", async t => {
  const request = await fixture(t);
  const { items: [player] } = await request(players);
  const path = `${players}/${player.player_id}`;
  const saved = await request(path + "/profile", edit(player, {
    display_name: "  小雨  ", status: "blocked",
    contacts: { expected_version: 0, phone: "+86 (138) 1234-5678", email: email.toUpperCase() },
  }));
  assert.deepEqual(saved, {
    player_id: player.player_id, display_name: "小雨", status: "blocked",
    contacts: { version: 1, phone: "138****5678", email: "t***@example.test" },
  });
  const active = await request(path + "/profile", edit(saved, { status: "active" }));
  assert.deepEqual(active, { player_id: player.player_id, display_name: "小雨", status: "active" });
  assert.deepEqual((await request(path)).contacts, saved.contacts);
  const unbound = await request(path + "/profile", edit(active, {
    contacts: { expected_version: 1, phone: null },
  }));
  assert.deepEqual(unbound, { ...active, contacts: { ...saved.contacts, version: 2, phone: null } });
  assert.deepEqual((await request(path)).contacts, unbound.contacts);
});

test("资料过期、联系方式过期或被占用时，合并保存不写入任何字段", async t => {
  const request = await fixture(t);
  const { items: [player, other] } = await request(players);
  const path = `${players}/${player.player_id}`;
  await request(`${players}/${other.player_id}/contacts`, bindBoth);
  await request(path + "/contacts", { expected_version: 0, phone: "13912345678" });
  await request(path + "/profile", edit(player, { display_name: "小晴" }));
  const current = await request(path);
  const changes = { display_name: "小雨", status: "blocked" };
  for (const [original, contacts, code] of [
    [player, { expected_version: 1, phone: null }, "PLAYER_CHANGED"],
    [current, { expected_version: 0, phone: null }, "CONTACTS_CHANGED"],
    [current, { expected_version: 1, phone, email: "other@example.test" }, "PHONE_IN_USE"],
    [current, { expected_version: 1, phone: null, email }, "EMAIL_IN_USE"],
  ]) {
    await request(path + "/profile", edit(original, { ...changes, contacts }), 409, code);
    assert.deepEqual(await request(path), current);
  }
});

test("合并保存校验嵌套联系方式和角色权限，运营可以改名和绑定", async t => {
  const request = await fixture(t, "operator");
  const { items: [player] } = await request(players);
  const path = `${players}/${player.player_id}`;
  const before = await request(path);
  const body = edit(player, { display_name: "小风", contacts: bindBoth });
  for (const contacts of [
    null, [], "phone", {}, { phone }, { expected_version: 0 }, { ...bindBoth, status: "blocked" },
    { ...bindBoth, expected_version: "0" }, { ...bindBoth, phone: "" }, { ...bindBoth, email: "bad@" },
  ]) {
    await request(path + "/profile", { ...body, contacts }, 400);
  }
  await request(path + "/profile", { ...body, status: "blocked" }, 403);
  await request.login("dev-viewer");
  await request(path + "/profile", body, 403);
  await request.login("dev-admin");
  assert.deepEqual(await request(path), before);
  const saved = await request(path + "/profile", body);
  assert.equal(saved.display_name, body.display_name);
  assert.equal(saved.contacts.version, 1);
  assert.deepEqual((await request(path)).contacts, saved.contacts);
});
