const { readJson } = require("../../http");
const { badRequest } = require("../../lib/errors");
const { playerIdentity } = require("../../core/player");
const { historyQuery } = require("../../core/requests");
const { wishPools, openPool, parsePoolId, drawRequest } = require("./service");

function wishQuery(url, history = false) {
  const params = new URLSearchParams(url.searchParams);
  const ids = params.getAll("pool_id");
  params.delete("pool_id");
  if (ids.length > 1 || (!history && params.toString())) throw badRequest("INVALID_REQUEST", "查询参数无效");
  return { poolId: parsePoolId(ids[0]), ...(history && historyQuery(params)) };
}

async function handleWishRoutes({ req, url, repo, send, cfg }) {
  if (req.method === "GET" && url.pathname === "/v1/wish/pool") {
    send(200, { ok: true, data: openPool(wishQuery(url).poolId).info });
  } else if (req.method === "GET" && url.pathname === "/v1/wish/pools") {
    if (url.search) throw badRequest("INVALID_REQUEST", "查询开放奖池无需传入参数");
    const now = Date.now();
    const items = wishPools.filter(pool => pool.isOpen(now)).map(pool => pool.info);
    send(200, { ok: true, data: { items } });
  } else if (req.method === "POST" && url.pathname === "/v1/wish/draw") {
    const identity = playerIdentity(req, cfg);
    const request = drawRequest(await readJson(req, 4096));
    send(200, { ok: true, data: await repo.drawWish(identity, request) });
  } else if (req.method === "GET" && url.pathname === "/v1/wish/history") {
    const identity = playerIdentity(req, cfg);
    send(200, { ok: true, data: await repo.wishHistory(identity, wishQuery(url, true)) });
  } else {
    return false;
  }
  return true;
}

module.exports = { handleWishRoutes };
