const { playerIdentity } = require("../../core/player");
const { pointsQuery } = require("./service");

async function handlePointsRoutes({ req, url, repo, cfg, send }) {
  if (req.method !== "GET" || url.pathname !== "/v1/points/history") return false;
  const identity = playerIdentity(req, cfg);
  const data = await repo.pointsHistory(identity, pointsQuery(url.searchParams));
  send(200, { ok: true, data });
  return true;
}

module.exports = { handlePointsRoutes };
