const { shanghaiDayRangeUtc } = require("../lib/time");
const { requestHash } = require("../lib/canonical");
const { badRequest, notFound, forbidden } = require("../lib/errors");

const UUID_RE =
  /^[0-9a-f]{8}-[0-9a-f]{4}-[1-5][0-9a-f]{3}-[89ab][0-9a-f]{3}-[0-9a-f]{12}$/i;

function parseLimit(value, fallback = 20, max = 100) {
  const parsed = Number(value);
  if (!Number.isFinite(parsed) || parsed <= 0) return fallback;
  return Math.min(Math.floor(parsed), max);
}

async function getAdminMe(repo, admin) {
  const { start, end } = shanghaiDayRangeUtc();
  const dailyGranted = await repo.getDailyGranted(admin.admin_id, start, end);
  return {
    admin_id: admin.admin_id,
    display_name: admin.display_name,
    role: admin.role,
    per_grant_limit: Number(admin.per_grant_limit),
    daily_grant_limit: Number(admin.daily_grant_limit),
    daily_granted: dailyGranted,
  };
}

async function searchPlayers(repo, query, limit) {
  const items = await repo.searchPlayers(query, parseLimit(limit, 20, 100));
  return { items };
}

async function getPlayerDetail(repo, playerId) {
  if (!UUID_RE.test(String(playerId || ""))) {
    throw badRequest("INVALID_REQUEST", "player_id 格式不正确");
  }
  const { start, end } = shanghaiDayRangeUtc();
  const detail = await repo.getPlayerDetail(playerId, start, end);
  if (!detail) {
    throw notFound("PLAYER_NOT_FOUND", "玩家不存在");
  }
  return detail;
}

async function deletePlayer(repo, admin, playerId, input) {
  if (!admin || admin.role !== "owner") {
    throw forbidden("FORBIDDEN", "只有所有者可以删除账号");
  }
  if (!UUID_RE.test(String(playerId || ""))) {
    throw badRequest("INVALID_REQUEST", "player_id 格式不正确");
  }
  const confirm = String((input && input.confirm_player_id) || "").trim();
  if (confirm !== playerId) {
    throw badRequest("CONFIRM_REQUIRED", "请输入玩家 ID 确认删除");
  }
  const result = await repo.deletePlayer(playerId);
  if (!result) {
    throw notFound("PLAYER_NOT_FOUND", "玩家不存在");
  }
  return {
    ...result,
    deleted_by: admin.admin_id,
  };
}

async function grantPoints(repo, admin, input) {
  const playerId = String(input.player_id || "");
  if (!UUID_RE.test(playerId)) {
    throw badRequest("INVALID_REQUEST", "player_id 格式不正确");
  }

  const points = Number(input.points);
  if (!Number.isInteger(points) || points <= 0) {
    throw badRequest("INVALID_REQUEST", "积分数量必须是正整数");
  }

  const reason = String(input.reason || "").trim();
  if (!reason) {
    throw badRequest("INVALID_REASON", "发放原因不能为空");
  }
  if (reason.length > 500) {
    throw badRequest("INVALID_REASON", "发放原因不能超过 500 字");
  }

  const requestKey = String(input.request_key || "").trim();
  if (!requestKey) {
    throw badRequest("INVALID_REQUEST", "request_key 不能为空");
  }
  if (requestKey.length > 128) {
    throw badRequest("INVALID_REQUEST", "request_key 不能超过 128 字符");
  }

  const hash = requestHash({
    admin_id: admin.admin_id,
    player_id: playerId,
    points,
    reason,
  });
  const { start, end } = shanghaiDayRangeUtc();

  return repo.grantPoints({
    admin,
    playerId,
    points,
    reason,
    requestKey,
    requestHash: hash,
    dayStart: start,
    dayEnd: end,
  });
}

async function listOperations(repo, limit, playerId) {
  const items = await repo.listOperations(
    parseLimit(limit, 50, 100),
    String(playerId || "")
  );
  return { items };
}

module.exports = {
  getAdminMe,
  searchPlayers,
  getPlayerDetail,
  deletePlayer,
  grantPoints,
  listOperations,
  parseLimit,
  UUID_RE,
};
