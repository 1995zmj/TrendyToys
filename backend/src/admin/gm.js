const { playerIdentity, requirePlayer } = require("../core/player");
const { readJson } = require("../http");
const adminService = require("./service");
const {
  AppError,
  badRequest,
  notFound,
} = require("../lib/errors");

/**
 * 玩家侧 GM 自助操作。
 * 只允许操作“令牌对应的自己”，不接受 player_id 参数。
 * 由 GM_SELF_DELETE_ENABLED 控制，生产环境必须关闭。
 */
async function handleGmRoutes({ req, url, repo, send, cfg }) {
  if (!url.pathname.startsWith("/v1/gm/")) {
    return false;
  }
  if (!cfg.gmSelfDeleteEnabled) {
    throw new AppError(403, "GM_DISABLED", "GM 功能未开启");
  }
  if (req.method !== "POST") {
    throw notFound("NOT_FOUND", "GM 接口不存在");
  }
  const isDelete = url.pathname === "/v1/gm/self/delete";
  const isPoints = url.pathname === "/v1/gm/self/points";
  if (!isDelete && !isPoints) {
    throw notFound("NOT_FOUND", "GM 接口不存在");
  }

  const { issuer, subject, playerId } = playerIdentity(req, cfg);
  const player = requirePlayer(await repo.getPlayerByIdentity(issuer, subject), playerId);

  if (isPoints) {
    const body = await readJson(req);
    const points = Number(body.points);
    if (!Number.isInteger(points) || points <= 0 || points > 10000) {
      throw badRequest("INVALID_REQUEST", "points 必须是 1-10000 的整数");
    }
    const admin = await repo.getOwnerAdmin();
    if (!admin) {
      throw new AppError(503, "GM_ADMIN_NOT_CONFIGURED", "GM 管理员未配置");
    }
    const requestKey = `gm-self:${player.player_id}:${Date.now()}:${Math.random()
      .toString(36)
      .slice(2, 8)}`;
    const result = await adminService.grantPoints(repo, admin, {
      player_id: player.player_id,
      points,
      reason: "积分发放",
      internal_note: "GM 自助加积分",
      request_key: requestKey,
    });
    send(200, {
      ok: true,
      data: {
        points,
        balance_after: result.balance_after,
        operation_id: result.operation_id,
      },
    });
    return true;
  }

  const result = await repo.deletePlayer(player.player_id);
  if (!result) {
    throw notFound("PLAYER_NOT_FOUND", "玩家不存在");
  }

  send(200, {
    ok: true,
    data: {
      ...result,
      deleted_by: "self",
    },
  });
  return true;
}

module.exports = { handleGmRoutes };
