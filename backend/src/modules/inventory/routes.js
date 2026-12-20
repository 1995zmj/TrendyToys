const { playerIdentity } = require("../../core/player");
const { historyQuery } = require("../../core/requests");
const { badRequest } = require("../../lib/errors");

async function handleInventoryRoutes({ req, url, repo, cfg, send }) {
  if (req.method !== "GET") return false;
  if (url.pathname === "/v1/inventory") {
    const identity = playerIdentity(req, cfg);
    if (url.search) throw badRequest("INVALID_REQUEST", "查询库存无需传入参数");
    send(200, { ok: true, data: await repo.getInventory(identity) });
  } else if (url.pathname === "/v1/inventory/history") {
    const identity = playerIdentity(req, cfg);
    send(200, { ok: true, data: await repo.inventoryHistory(identity, historyQuery(url.searchParams)) });
  } else {
    return false;
  }
  return true;
}

module.exports = { handleInventoryRoutes };
