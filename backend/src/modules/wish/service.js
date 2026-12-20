const { requestHash } = require("../../lib/canonical");
const { badRequest, conflict, notFound } = require("../../lib/errors");
const { newId } = require("../../lib/ids");
const { parseKey } = require("../../core/requests");
const { buildWishPools, counts, poolIdPattern } = require("../../lib/wishPool");
const { applyChange, checkCosts } = require("../inventory/service");

const wishPools = buildWishPools(
  require("../../config/tables/WishPool.json"), require("../../config/tables/WishReward.json"),
  require("../../config/tables/Resource.json"), require("../../config/tables/WishSkin.json")
);
const wishItems = [...new Set(wishPools.flatMap(pool => pool.items))];

function parsePoolId(id) {
  if (id !== undefined && (typeof id !== "string" || !poolIdPattern.test(id))) {
    throw badRequest("INVALID_REQUEST", "pool_id 格式不正确");
  }
  return id;
}

function openPool(id) {
  const now = Date.now();
  const pool = id ? wishPools.find(item => item.info.pool_id === id) : wishPools.find(item => item.isOpen(now));
  if (id && !pool) throw notFound("WISH_POOL_NOT_FOUND", "奖池不存在");
  if (!pool?.isOpen(now)) throw conflict("WISH_POOL_CLOSED", "奖池未开放");
  return pool;
}

function drawRequest(body) {
  const { count, request_key, pool_version, pool_id } = body;
  if (Object.keys(body).some(key => !["count", "request_key", "pool_version", "pool_id"].includes(key)) ||
      !counts.includes(count) || typeof pool_version !== "string" || !/^[0-9a-f]{64}$/.test(pool_version)) {
    throw badRequest("INVALID_REQUEST", "请提供祈愿次数、请求编号和奖池版本");
  }
  return {
    count, requestKey: parseKey(request_key), poolId: parsePoolId(pool_id), version: pool_version,
    // 省略 pool_id 时沿用旧请求摘要，过期、下架或改版后的重试仍能命中原订单。
    hash: requestHash({ action: "wish", count, pool_version, ...(pool_id && { pool_id }) }),
  };
}

// 仅在持有玩家锁并排除重放后，才选择当前开放池并读取进度。
function drawPool(request) {
  const pool = openPool(request.poolId);
  if (request.version !== pool.info.pool_version) {
    throw conflict("WISH_POOL_CHANGED", "奖池已更新，请重新查看概率后再祈愿");
  }
  return pool;
}

function settleWish(playerId, request, current, pool, pityBefore) {
  // 等待查询进度和目录期间也可能跨过开放边界。
  if (drawPool(request) !== pool) throw conflict("WISH_POOL_CHANGED", "请重新选择奖池");
  const { pool_id, cost_id, unit_cost } = pool.info;
  const cost = request.count * unit_cost;
  const costs = { [cost_id]: cost };
  checkCosts(current, costs);
  const draws = pool.draw(request.count, pityBefore);
  const grants = {};
  for (const id of draws.rewards) grants[id] = (grants[id] || 0) + 1;
  const change = applyChange(current, costs, grants);
  const result = {
    operation_id: newId(), player_id: playerId, request_key: request.requestKey,
    pool_id, pool_version: request.version, count: request.count, cost_id, cost,
    cost_before: current[cost_id], cost_after: change.inventory[cost_id] ?? 0,
    gem_before: current.gem ?? 0, gem_after: change.inventory.gem ?? 0,
    pity_before: pityBefore, ...draws,
    new_skin_ids: Object.keys(grants).filter(id => !current[id]),
    created_at: new Date().toISOString(),
  };
  return { ...change, result };
}

function wishCommand(request, pool, pityBefore) {
  return {
    reason: "wish", requestKey: request.requestKey, hash: request.hash, items: pool.items,
    settle: (playerId, current) => settleWish(playerId, request, current, pool, pityBefore),
  };
}

module.exports = { wishPools, wishItems, parsePoolId, openPool, drawRequest, drawPool, wishCommand };
