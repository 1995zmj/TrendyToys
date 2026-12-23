// Run on the TEST host via its loopback Nginx listener, with Node 22 and sudo.
// No URLs, credentials or target player IDs are accepted from the command line.
import { randomUUID } from "node:crypto";
import { readFile } from "node:fs/promises";
import { isDeepStrictEqual } from "node:util";

const origin = "http://127.0.0.1:17880";
const runId = randomUUID();
const marker = "smoke-" + runId.slice(0, 16);
let stage = "startup";
let trackedId = "";
let requests = 0;

// Do not log response bodies, headers, URLs with query strings or error objects.
class CheckFailure extends Error {}
function check(ok, description) {
  if (!ok) throw new CheckFailure(description);
}

async function request(path, token, body, status = 200) {
  stage = path.split("?")[0];
  requests++;
  const response = await fetch(origin + path, {
    method: body ? "POST" : "GET",
    headers: {
      ...(token && { Authorization: "Bearer " + token }),
      ...(body && { "Content-Type": "application/json" }),
    },
    body: body && JSON.stringify(body),
    redirect: "error",
    signal: AbortSignal.timeout(15000),
  });
  check(response.status === status, "HTTP " + response.status + ", expected " + status);
  return response;
}

async function api(path, token, body, status = 200, errorCode) {
  const response = await request("/game-api/" + path, token, body, status);
  const result = await response.json();
  if (status === 200) {
    check(result.ok === true && result.data, "Invalid success envelope");
    return result.data;
  }
  check(result.ok === false && !result.data && result.error?.code === errorCode, "Unexpected error code");
}

async function checkSite() {
  check((await api("healthz")).status === "ok", "Service unhealthy");
  check((await api("readyz")).db === "ok", "Database unavailable");
  check((await (await request("/admin/")).text()).includes('id="admin-login-form"'), "Missing login page");
  const config = await (await request("/admin/config.js")).text();
  check(config.includes("/game-api") && /devLogin["']?\s*:\s*false/.test(config), "Incorrect admin API or dev login");
  check((await (await request("/admin/app.js")).text()).includes("/v1/auth/admin"), "Missing admin login client");
  const html = await (await request("/trendytoys/app/")).text();
  const entry = html.match(/['"]\.\/(index(?:\.[a-zA-Z0-9_-]+)?\.js)['"]/);
  check(html.includes("GameCanvas") && entry, "Missing Cocos startup script");
  const script = await (await request("/trendytoys/app/" + entry[1])).text();
  check(script.includes("System.register"), "Invalid Cocos startup script");
  const version = await (await request("/trendytoys/version.json")).json();
  check(version.protocol === 1 && version.enabled === true &&
    version.game?.baseUrl === "/trendytoys/remote/game/" &&
    /^[a-zA-Z0-9_-]{1,64}$/.test(version.game.version), "Invalid update manifest");
  const bundle = version.game.baseUrl + "config." + version.game.version + ".json";
  check((await (await request(bundle)).json()).name === "game", "Missing remote game bundle");
  console.log("PASS health, DB, admin web, Cocos entry and hot update");
}

async function checkPoints(admin, token, playerId) {
  const operations = [];
  for (const [path, points, reason, delta, balance] of [
    ["grants", 15, "测试奖励", 15, 15],
    ["deductions", 10, "测试奖励回收", -10, 5],
  ]) {
    const input = {
      player_id: playerId, points, reason, internal_note: "private-" + path + "-" + runId,
      request_key: path + "-" + runId,
    };
    const endpoint = "v1/admin/" + path;
    const first = await api(endpoint, admin, input);
    check(first.operation_id && first.player_id === playerId && first.points_delta === delta &&
      first.balance_after === balance, "Invalid adjustment receipt");
    check(isDeepStrictEqual(await api(endpoint, admin, input), first), "Duplicate adjustment changed receipt");
    await api(endpoint, admin, { ...input, internal_note: "changed" }, 409, "REQUEST_KEY_REUSED");
    operations.unshift({ id: first.operation_id, reason, delta, balance, note: input.internal_note });
  }

  const profile = await api("v1/admin/players/" + playerId, admin);
  const history = await api("v1/points/history", token);
  check(profile.balance === 5 && profile.recent_ledger.length === 2 &&
    history.balance === 5 && history.items.length === 2, "Ledger count or balance mismatch");
  const publicFields = ["balance_after", "balance_before", "created_at", "delta", "ledger_id", "reason"];
  const visible = JSON.stringify(history);
  for (const [i, op] of operations.entries()) {
    const ledger = profile.recent_ledger[i];
    const detail = profile.recent_operations.find(row => row.operation_id === op.id);
    check(detail?.reason === op.reason && detail.internal_note === op.note &&
      ledger.operation_id === op.id && ledger.internal_note === op.note, "Admin detail mismatch");
    const row = history.items[i];
    check(row.reason === op.reason && row.delta === op.delta && row.balance_after === op.balance &&
      row.balance_before === op.balance - op.delta && row.ledger_id === String(ledger.ledger_id), "Player detail mismatch");
    check(isDeepStrictEqual(Object.keys(row).sort(), publicFields) &&
      !visible.includes(op.note) && !visible.includes("internal_note"), "Private information in player response");
  }
  console.log("PASS grant +15, deduct -10, balance 5, replay, detail and note privacy");
}

async function checkWish(token, player) {
  const pool = await api("v1/wish/pool");
  const before = await api("v1/inventory", token);
  check(before.balance === 5 && isDeepStrictEqual(before.inventory, player.inventory), "Unexpected initial inventory");
  const params = { pool_id: pool.pool_id, pool_version: pool.pool_version, count: 1, request_key: runId };
  const draw = await api("v1/wish/draw", token, params);
  check(isDeepStrictEqual(await api("v1/wish/draw", token, params), draw), "Wish replay changed receipt");
  const { result, inventory } = draw;
  check(result.player_id === player.player_id && result.rewards.length === 1 &&
    pool.rewards.some(item => item.id === result.rewards[0]) && result.cost === pool.unit_cost, "Bad reward or cost");
  const expected = { ...before.inventory };
  expected[pool.cost_id] -= pool.unit_cost;
  if (expected[pool.cost_id] === 0) delete expected[pool.cost_id];
  const reward = result.rewards[0];
  expected[reward] = (expected[reward] ?? 0) + 1;
  const after = await api("v1/inventory", token);
  check(after.balance === 5 && isDeepStrictEqual(expected, inventory) &&
    isDeepStrictEqual(after.inventory, expected), "Cost or inventory mismatch");
  const wishes = await api("v1/wish/history", token);
  const assets = await api("v1/inventory/history", token);
  check(isDeepStrictEqual(wishes.items, [result]) && assets.items.length === 2 &&
    assets.items[0].operation_id === result.operation_id && assets.items[0].reason === "wish" &&
    assets.items[1].reason === "player_init", "Wish history or asset ledger mismatch");
  console.log("PASS wish, replay, reward, inventory and asset ledger");
}

async function main() {
  await checkSite();
  await api("v1/auth/dev", null, {}, 404, "NOT_FOUND");
  await api("v1/admin/me", null, null, 401, "UNAUTHENTICATED");
  stage = "test admin credential";
  const password = (await readFile("/etc/trendytoys/admin-password", "utf8")).trim();
  check(password.length === 64, "Expected a 64-character generated secret");
  const { game_token: admin } = await api("v1/auth/admin", null, { username: "test-admin", password });
  check(admin && (await api("v1/admin/me", admin)).role === "owner", "Expected test owner");

  const { game_token: token, player, guest_key } = await api("v1/auth/guest", null, {});
  const id = player.player_id;
  check(player.is_new === true && player.balance === 0 && player.status === "active" && token &&
    /^[0-9a-f]{64}$/.test(guest_key) && /^[0-9a-f]{8}-[0-9a-f]{4}-4[0-9a-f]{3}-[89ab][0-9a-f]{3}-[0-9a-f]{12}$/.test(id),
    "Expected fresh guest");
  trackedId = id;
  const path = "v1/admin/players/" + id;
  await api(path + "/profile", admin, {
    display_name: marker, expected_display_name: player.display_name, expected_status: player.status,
  });
  await api("v1/admin/me", token, null, 403, "FORBIDDEN");
  await api("v1/gm/self/points", token, { points: 1 }, 403, "GM_DISABLED");
  console.log("PASS owner login, guest creation, access controls, dev login and self-service GM disabled");
  await checkPoints(admin, token, id);
  await checkWish(token, player);

  // Only delete our newly provisioned guest after both identities confirm the unique marker.
  const again = await api("v1/auth/guest", null, { guest_key });
  const detail = await api(path, admin);
  check(again.player.player_id === id && again.player.is_new === false && again.player.display_name === marker &&
    detail.player_id === id && detail.display_name === marker && detail.balance === 5 &&
    detail.recent_operations.length === 3, "Guest ownership or activity changed, refusing cleanup");
  const deleted = await api(path + "/delete", admin, { confirm_player_id: id });
  check(deleted.player_id === id && deleted.deleted.game_players === 1, "Cleanup could not be verified");
  await api(path, admin, null, 404, "PLAYER_NOT_FOUND");
  await api("v1/auth/guest", null, { guest_key }, 401, "GUEST_CREDENTIAL_INVALID");
  trackedId = "";
  console.log("PASS guest resume, cleanup and invalidation (" + requests + " requests)");
}

main().catch(error => {
  console.error("FAIL", stage, error instanceof CheckFailure ? error.message : "Request or validation failed");
  if (trackedId) console.error("Check test player", trackedId, marker);
  process.exitCode = 1;
});
