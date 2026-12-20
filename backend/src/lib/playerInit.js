const { loadResourceCatalog } = require("./resourceCatalog");

// 只校验本次建号要发的资源，未列出的物品不影响其他玩法。
function loadInitialInventory(table = require("../config/tables/PlayerInit.json"), catalog = loadResourceCatalog()) {
  if (!table || typeof table !== "object" || Array.isArray(table)) {
    throw new Error("新玩家初始资源表格式不正确");
  }
  const inventory = {};
  for (const [id, row] of Object.entries(table)) {
    if (!Object.hasOwn(catalog, id)) {
      throw new Error("未知的新玩家资源编号 " + id);
    }
    const quantity = row?.quantity;
    if (!Number.isInteger(quantity) || quantity < 0 || quantity > 4294967295) {
      throw new Error(id + " 的初始数量必须为 0 到 4294967295 的整数");
    }
    if (quantity === 0) continue;
    if (catalog[id].enabled === 0) throw new Error("初始赠送的皮肤未在 WishSkin.xlsx 启用 " + id);
    inventory[id] = quantity;
  }
  return inventory;
}

module.exports = { loadInitialInventory };
