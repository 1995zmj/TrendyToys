const { randomInt } = require("node:crypto");
const { requestHash } = require("./canonical");

const counts = [1, 10];
const poolIdPattern = /^[a-zA-Z][a-zA-Z0-9_-]{0,63}$/;
const validStars = stars => Number.isInteger(stars) && stars >= 1 && stars <= 5;

function entries(table, name) {
  if (!table || typeof table !== "object" || Array.isArray(table) || !Object.keys(table).length) {
    throw new Error(name + " 为空或格式错误");
  }
  return Object.entries(table);
}

// 表内为北京时间。回读检查，拒绝 Date.parse 自动进位的 2 月 30 日和 24 时等。
function beijingTime(value, fallback) {
  if (value === undefined || value === "") return fallback;
  if (typeof value === "string" && /^\d{4}-\d\d-\d\d \d\d:\d\d:\d\d$/.test(value)) {
    const iso = value.replace(" ", "T");
    const time = Date.parse(iso + "+08:00");
    if (Number.isFinite(time) && new Date(time + 8 * 3600000).toISOString().slice(0, 19) === iso) return time;
  }
  throw new Error("奖池时间须为有效的北京时间 YYYY-MM-DD HH:mm:ss " + value);
}

// 小数权重放大为整数，概率公示和实际抽取共用同一组区间。
function weightedGroup(rows) {
  let scale = 1;
  for (const { weight } of rows) {
    while (Math.round(weight * scale) / scale !== weight) {
      scale *= 10;
      if (!Number.isFinite(scale)) throw new Error("祈愿权重精度过高");
    }
  }
  let total = 0;
  const tickets = new Map();
  const limits = rows.map(({ id, weight }) => {
    const size = Math.round(weight * scale);
    total += size;
    if (size / scale !== weight || size < 1 || total >= 2 ** 48) {
      throw new Error("祈愿权重超出随机数范围，请简化权重比例");
    }
    tickets.set(id, size);
    return total;
  });
  return {
    probability: id => (tickets.get(id) || 0) / total,
    pick(random) {
      const roll = random(total);
      return rows[limits.findIndex(limit => roll < limit)];
    },
  };
}

function buildWishPool(id, spec, rewards, resources, skins) {
  const { name, enabled, costId, unitCost, startAt, endAt, pityCount, pityStars } = spec || {};
  if (!poolIdPattern.test(id) || typeof name !== "string" || !name.trim()) throw new Error("奖池编号或名称无效 " + id);
  if (enabled !== 0 && enabled !== 1) throw new Error("奖池启用值须为 0 或 1 " + id);
  if (typeof costId !== "string" || !Object.hasOwn(resources, costId)) throw new Error("奖池消耗资源无效 " + id);
  if (!Number.isInteger(unitCost) || unitCost <= 0 || unitCost * Math.max(...counts) > 0xffffffff) {
    throw new Error("奖池单价无效或十连费用超限 " + id);
  }
  const start = beijingTime(startAt, -Infinity);
  const end = beijingTime(endAt, Infinity);
  if (start >= end) throw new Error("奖池结束时间须晚于开始时间 " + id);
  if (!Number.isInteger(pityCount) || pityCount < 0 || pityCount > 1000000 ||
      ((pityCount > 0 || pityStars !== undefined) && !validStars(pityStars))) {
    throw new Error("奖池保底次数或星级无效 " + id);
  }
  const rows = entries(rewards, "奖池 " + id + " 的奖品").map(([skinId, reward]) => {
    const skin = skins[skinId];
    if (!/^char\d{6}$/.test(skinId) || skin?.enabled !== 1 || !validStars(skin.stars)) {
      throw new Error("祈愿皮肤未启用或星级无效 " + skinId);
    }
    const weight = reward?.weight;
    if (!Number.isFinite(weight) || weight <= 0) throw new Error("祈愿皮肤权重无效 " + skinId);
    return { id: skinId, weight, stars: skin.stars };
  });
  const normal = weightedGroup(rows);
  const qualifies = row => row.stars >= pityStars;
  const eligible = rows.filter(qualifies);
  if (pityCount && !eligible.length) throw new Error("奖池没有达到保底星级的奖品 " + id);
  const guaranteed = pityCount ? weightedGroup(eligible) : null;
  const rules = {
    pool_id: id, name, cost_id: costId, unit_cost: unitCost, counts,
    start_at: startAt || null, end_at: endAt || null,
    pity_count: pityCount, pity_stars: pityStars || null, rewards: rows,
  };
  const info = {
    ...rules, pool_version: requestHash(rules),
    rewards: rows.map(row => ({
      ...row, probability: normal.probability(row.id), pity_probability: guaranteed?.probability(row.id) ?? 0,
    })),
  };
  return {
    info,
    items: [costId, ...rows.map(row => row.id)].map(key => "resource." + key),
    isOpen: now => enabled === 1 && now >= start && now < end,
    draw(count, misses, random = randomInt) {
      const rewards = [], pityDraws = [];
      for (let i = 1; i <= count; i++) {
        const force = guaranteed && misses >= pityCount - 1;
        const skin = (force ? guaranteed : normal).pick(random);
        if (force) pityDraws.push(i);
        rewards.push(skin.id);
        misses = !guaranteed || qualifies(skin) ? 0 : misses + 1;
      }
      return { rewards, pity_draws: pityDraws, pity_after: misses };
    },
  };
}

function buildWishPools(poolTable, rewardTable, resources, skinTable) {
  const pools = entries(poolTable, "WishPool");
  for (const [id] of entries(rewardTable, "WishReward")) {
    if (!Object.hasOwn(poolTable, id)) throw new Error("奖品未关联奖池 " + id);
  }
  return pools.map(([id, spec]) => buildWishPool(id, spec, rewardTable[id], resources, skinTable));
}

module.exports = { buildWishPools, counts, poolIdPattern };
