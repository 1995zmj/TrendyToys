const { requestHash } = require("../../lib/canonical");
const { badRequest, conflict } = require("../../lib/errors");
const { newId } = require("../../lib/ids");
const { parseKey } = require("../../core/requests");
const { loadResourceCatalog } = require("../../lib/resourceCatalog");

const catalog = loadResourceCatalog();
const MAX_QUANTITY = 0xffffffff;

function amounts(items) {
  if (!items || typeof items !== "object" ||
      ![Object.prototype, null].includes(Object.getPrototypeOf(items))) {
    throw badRequest("INVALID_ASSET", "资源数量必须按编号提供");
  }
  for (const [id, quantity] of Object.entries(items)) {
    if (!Object.hasOwn(catalog, id) || !Number.isInteger(quantity) || quantity < 1 || quantity > MAX_QUANTITY) {
      throw badRequest("INVALID_ASSET", "资源编号或数量无效");
    }
  }
  return { ...items };
}

// 同一资产同时扣减和发放时，必须先能独立支付全部费用。
function checkCosts(current, costs) {
  for (const [id, cost] of Object.entries(costs)) {
    const before = current[id] ?? 0;
    if (before >= cost) continue;
    if (id === "gem") throw conflict("INSUFFICIENT_GEMS", "星钻不足", { cost, gem: before });
    throw conflict("INSUFFICIENT_ASSET", "资源不足", { id, cost, available: before });
  }
}

function applyChange(current, costs, rewards) {
  const debits = amounts(costs);
  const credits = amounts(rewards);
  checkCosts(current, debits);
  const inventory = { ...current };
  const changes = [];
  for (const id of new Set([...Object.keys(debits), ...Object.keys(credits)])) {
    const before = current[id] ?? 0;
    const after = before - (debits[id] || 0) + (credits[id] || 0);
    if (after > MAX_QUANTITY) throw conflict("INVENTORY_LIMIT", "资源持有数量达到上限", { id });
    if (after === before) continue;
    if (after) inventory[id] = after;
    else delete inventory[id];
    changes.push({ id, before, after, delta: after - before });
  }
  if (!changes.length) throw badRequest("EMPTY_CHANGE", "资产变更不能为空");
  return { inventory, changes };
}

// 仅由服务端业务模块构造，不从 HTTP 请求接收扣费或奖励清单。
function changeCommand(input) {
  if (!input || typeof input !== "object" ||
      Object.keys(input).some(key => !["reason", "requestKey", "costs", "rewards"].includes(key))) {
    throw badRequest("INVALID_REQUEST", "资产变更参数无效");
  }
  const { reason, requestKey, costs = {}, rewards = {} } = input;
  if (typeof reason !== "string" || !/^[a-z][a-z0-9_.:-]{0,63}$/.test(reason) ||
      reason === "wish" || reason === "player_init") {
    throw badRequest("INVALID_REASON", "资产变更来源无效");
  }
  const debit = amounts(costs);
  const credit = amounts(rewards);
  const ids = [...new Set([...Object.keys(debit), ...Object.keys(credit)])];
  if (!ids.length) throw badRequest("EMPTY_CHANGE", "资产变更不能为空");
  return {
    reason, requestKey: parseKey(requestKey),
    hash: requestHash({ reason, costs: debit, rewards: credit }),
    items: ids.map(id => "resource." + id),
    settle: (_playerId, current) => applyChange(current, debit, credit),
  };
}

function settle(playerId, command, current) {
  const { inventory, changes, result } = command.settle(playerId, current);
  const entry = {
    operation_id: result?.operation_id ?? newId(), player_id: playerId,
    request_key: command.requestKey, reason: command.reason, changes,
    created_at: result?.created_at ?? new Date().toISOString(),
  };
  return { inventory, entry, result: result ?? entry };
}

function initialGrant(playerId, resources) {
  if (!Object.keys(resources).length) return { inventory: {} };
  const command = {
    reason: "player_init", requestKey: "init." + playerId,
    hash: requestHash({ reason: "player_init", rewards: resources }),
    settle: () => applyChange({}, {}, resources),
  };
  return { ...settle(playerId, command, {}), hash: command.hash };
}

function replay(command, hash, result, inventory) {
  if (hash !== command.hash || !result || result.request_key !== command.requestKey) {
    throw conflict("REQUEST_KEY_REUSED", "请求编号已用于其他操作或原结果不完整");
  }
  return { result, inventory };
}

module.exports = { applyChange, checkCosts, changeCommand, initialGrant, settle, replay };
