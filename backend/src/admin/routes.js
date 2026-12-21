const { authenticateAdmin, requireAdminWrite } = require("../auth");
const adminService = require("./service");
const { createPlayer, updatePlayerProfile, updatePlayerContacts } = require("./players");
const { readJson } = require("../http");
const { notFound } = require("../lib/errors");

async function handleAdminRoutes({ req, res, url, repo, send, cfg }) {
  if (!url.pathname.startsWith("/v1/admin/")) {
    return false;
  }

  res.setHeader("Cache-Control", "no-store");
  const admin = await authenticateAdmin(req, repo, cfg);
  if (req.method === "POST") requireAdminWrite(admin);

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

  if (req.method === "POST" && url.pathname === "/v1/admin/players") {
    const data = await createPlayer(repo, admin, await readJson(req), cfg);
    send(200, { ok: true, data });
    return true;
  }

  const profileMatch = /^\/v1\/admin\/players\/([^/]+)\/profile$/.exec(url.pathname);
  if (req.method === "POST" && profileMatch) {
    const data = await updatePlayerProfile(
      repo, admin, decodeURIComponent(profileMatch[1]), await readJson(req)
    );
    send(200, { ok: true, data });
    return true;
  }

  const contactsMatch = /^\/v1\/admin\/players\/([^/]+)\/contacts$/.exec(url.pathname);
  if (req.method === "POST" && contactsMatch) {
    const data = await updatePlayerContacts(
      repo, admin, decodeURIComponent(contactsMatch[1]), await readJson(req)
    );
    send(200, { ok: true, data });
    return true;
  }

  const playerMatch = /^\/v1\/admin\/players\/([^/]+)$/.exec(url.pathname);
  if (req.method === "GET" && playerMatch) {
    const data = await adminService.getPlayerDetail(
      repo,
      decodeURIComponent(playerMatch[1]),
      admin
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

  const deduct = url.pathname === "/v1/admin/deductions";
  if (req.method === "POST" && (url.pathname === "/v1/admin/grants" || deduct)) {
    const body = await readJson(req);
    const adjust = deduct ? adminService.deductPoints : adminService.grantPoints;
    const data = await adjust(repo, admin, body);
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
