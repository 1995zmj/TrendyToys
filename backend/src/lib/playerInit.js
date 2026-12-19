// 在导表及云函数加载时校验同一套规则。试玩数量和积分都不进入正式库存。
const baseIds = ["energy", "coin", "gem", "packs", "toys", "cards"];

function loadInitialInventory(table = require("../config/player-init.json")) {
  if (!table || typeof table !== "object" || Array.isArray(table)) {
    throw new Error("新玩家初始资源表格式不正确");
  }
  const inventory = {};
  for (const id of baseIds) {
    if (!Object.hasOwn(table, id)) throw new Error("新玩家初始资源表缺少 " + id);
  }
  for (const [id, row] of Object.entries(table)) {
    if (!baseIds.includes(id) && !/^char[0-9]{6}$/.test(id)) {
      throw new Error("未知的新玩家资源编号 " + id);
    }
    const quantity = row?.quantity;
    if (!Number.isInteger(quantity) || quantity < 0 || quantity > 4294967295) {
      throw new Error(id + " 的初始数量必须为 0 到 4294967295 的整数");
    }
    if (quantity > 0) inventory[id] = quantity;
  }
  return inventory;
}

module.exports = { baseIds, loadInitialInventory };
