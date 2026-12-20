// game_items.item_id 为 64 位 ASCII，其中 "resource." 占 9 位。
const resourceId = /^[A-Za-z][A-Za-z0-9_-]{0,54}$/;
const skinId = /^char[0-9]{6}$/;

function resourceName(id, value) {
  if (typeof value !== "string" || !value.trim() || value.trim().length > 100 || /[\\\x00-\x1f]/.test(value)) {
    throw new Error("资源名称无效 " + id);
  }
  return value.trim();
}

// 运行时只需皮肤编号和启用状态。导表时传入含名称的 WishSkin 行以生成物品目录。
function loadResourceCatalog(
  resources = require("../config/tables/Resource.json"),
  skins = require("../config/tables/WishSkin.json")
) {
  for (const [name, table] of [["Resource", resources], ["WishSkin", skins]]) {
    if (!table || typeof table !== "object" || Array.isArray(table)) {
      throw new Error(name + " 资源表格式不正确");
    }
  }
  const catalog = Object.create(null);
  for (const [id, row] of Object.entries(resources)) {
    if (!resourceId.test(id) || skinId.test(id) || id === "points" || Object.hasOwn(Object.prototype, id)) {
      throw new Error("Resource 普通资源编号无效或已保留 " + id);
    }
    catalog[id] = { name: resourceName(id, row?.name) };
  }
  for (const [id, row] of Object.entries(skins)) {
    if (!skinId.test(id) || (row?.enabled !== 0 && row?.enabled !== 1)) {
      throw new Error("WishSkin 皮肤编号或启用状态无效 " + id);
    }
    catalog[id] = { enabled: row.enabled };
    if (row.name !== undefined) catalog[id].name = resourceName(id, row.name);
  }
  return catalog;
}

module.exports = { loadResourceCatalog };
