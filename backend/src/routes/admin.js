const { authenticateAdmin, requireGrantRole } = require("../auth");
const adminService = require("../services/admin");
const { readJson } = require("../http");
const { notFound } = require("../lib/errors");

async function handleAdminRoutes({ req, url, repo, send }) {
  if (!url.pathname.startsWith("/v1/admin/")) {
    return false;
  }

  const { admin } = await authenticateAdmin(req, repo);

  if (req.method === "GET" && url.pathname === "/v1/admin/me") {
    const data = await adminService.getAdminMe(repo, admin);
    send(200, { ok: true, data });
    return true;
  }

  if (req.method === "GET" && url.pathname === "/v1/admin/players") {
    const data = await adminService.searchPlayers(
      repo,
      url.searchParams.get("q"),
      url.searchParams.get("limit")
    );
    send(200, { ok: true, data });
    return true;
  }

  const playerMatch = /^\/v1\/admin\/players\/([^/]+)$/.exec(url.pathname);
  if (req.method === "GET" && playerMatch) {
    const data = await adminService.getPlayerDetail(
      repo,
      decodeURIComponent(playerMatch[1])
    );
    send(200, { ok: true, data });
    return true;
  }

  const deleteMatch = /^\/v1\/admin\/players\/([^/]+)\/delete$/.exec(url.pathname);
  if (req.method === "POST" && deleteMatch) {
    const body = await readJson(req);
    const data = await adminService.deletePlayer(
      repo,
      admin,
      decodeURIComponent(deleteMatch[1]),
      body
    );
    send(200, { ok: true, data });
    return true;
  }

  if (req.method === "POST" && url.pathname === "/v1/admin/grants") {
    requireGrantRole(admin);
    const body = await readJson(req);
    const data = await adminService.grantPoints(repo, admin, body);
    send(200, { ok: true, data });
    return true;
  }

  if (req.method === "GET" && url.pathname === "/v1/admin/operations") {
    const data = await adminService.listOperations(
      repo,
      url.searchParams.get("limit"),
      url.searchParams.get("player_id")
    );
    send(200, { ok: true, data });
    return true;
  }

  throw notFound("NOT_FOUND", "管理接口不存在");
}

module.exports = { handleAdminRoutes };
