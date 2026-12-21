const { shanghaiDayRangeUtc } = require("../lib/time");
const { requestHash } = require("../lib/canonical");
const { badRequest, notFound, forbidden, conflict } = require("../lib/errors");
const { newId } = require("../lib/ids");

const { requirePlayerId } = require("./players");

function parseLimit(value, fallback) {
  const parsed = Number(value);
  if (!Number.isFinite(parsed) || parsed <= 0) return fallback;
  return Math.min(Math.floor(parsed), 100);
}

async function getAdminMe(repo, admin) {
  const { start, end } = shanghaiDayRangeUtc();
  const daily = await repo.getDailyPoints(admin.admin_id, start, end);
  return {
    admin_id: admin.admin_id,
    display_name: admin.display_name,
    role: admin.role,
    per_grant_limit: Number(admin.per_grant_limit),
    daily_grant_limit: Number(admin.daily_grant_limit),
    daily_granted: daily.granted,
    daily_deducted: daily.deducted,
  };
}

async function searchPlayers(repo, query, limit) {
  const items = await repo.searchPlayers(query, parseLimit(limit, 20));
  return { items };
}

async function getPlayerDetail(repo, playerId, admin) {
  requirePlayerId(playerId);
  const { start, end } = shanghaiDayRangeUtc();
  const includeContacts = admin?.role === "owner" || admin?.role === "operator";
  const detail = await repo.getPlayerDetail(playerId, start, end, includeContacts);
  if (!detail) {
    throw notFound("PLAYER_NOT_FOUND", "玩家不存在");
  }
  return detail;
}

async function deletePlayer(repo, admin, playerId, input) {
  if (!admin || admin.role !== "owner") {
    throw forbidden("FORBIDDEN", "只有所有者可以删除账号");
  }
  requirePlayerId(playerId);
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

async function adjustPoints(repo, admin, input, kind) {
  const playerId = input.player_id;
  requirePlayerId(playerId);

  const points = typeof input.points === "string" ? Number(input.points) : input.points;
  if (!Number.isSafeInteger(points) || points <= 0) {
    throw badRequest("INVALID_REQUEST", "积分数量必须是正整数");
  }

  const reason = typeof input.reason === "string" ? input.reason.trim() : "";
  if (!reason) {
    throw badRequest("INVALID_REASON", "积分调整原因不能为空");
  }
  if (Array.from(reason).length > 500) {
    throw badRequest("INVALID_REASON", "积分调整原因不能超过 500 字");
  }
  if (Object.hasOwn(input, "internal_note") && typeof input.internal_note !== "string") {
    throw badRequest("INVALID_INTERNAL_NOTE", "内部备注必须是字符串");
  }
  const internalNote = (input.internal_note ?? "").trim();
  if (Array.from(internalNote).length > 500) {
    throw badRequest("INVALID_INTERNAL_NOTE", "内部备注不能超过 500 字");
  }

  const requestKey = typeof input.request_key === "string" ? input.request_key.trim() : "";
  if (!requestKey) {
    throw badRequest("INVALID_REQUEST", "request_key 不能为空");
  }
  if (requestKey.length > 128) {
    throw badRequest("INVALID_REQUEST", "request_key 不能超过 128 字符");
  }
  if (!/^[\x20-\x7e]+$/.test(requestKey)) {
    throw badRequest("INVALID_REQUEST", "request_key 只能包含可打印的 ASCII 字符");
  }

  // 无备注时沿用旧请求摘要，扣除仍用负数区分。
  const delta = kind === "admin_deduct" ? -points : points;
  const hash = requestHash({
    admin_id: admin.admin_id,
    player_id: playerId,
    points: delta,
    reason,
    ...(internalNote && { internal_note: internalNote }),
  });

  return repo.adjustPoints({
    admin,
    playerId,
    kind,
    delta,
    reason,
    internalNote,
    requestKey,
    requestHash: hash,
  });
}

// 在管理员和积分账户锁内，按方向分别核算当日用量。两个存储实现使用相同规则。
function settlePoints(admin, player, delta, daily) {
  if (!player) throw notFound("PLAYER_NOT_FOUND", "玩家不存在");
  if (player.status === "blocked") throw forbidden("PLAYER_BLOCKED", "玩家已被封禁");

  const points = Math.abs(delta);
  const action = delta < 0 ? "扣除" : "发放";
  const used = delta < 0 ? daily.deducted : daily.granted;
  const limit = Number(admin.daily_grant_limit);
  if (points > admin.per_grant_limit) {
    throw conflict("ADMIN_LIMIT_EXCEEDED", `单次${action}不能超过 ${admin.per_grant_limit}`);
  }
  if (used + points > limit) {
    throw conflict("ADMIN_LIMIT_EXCEEDED", `今日${action}额度不足，剩余 ${Math.max(0, limit - used)}`);
  }

  const balance = Number(player.balance) + delta;
  if (balance < 0) throw conflict("INSUFFICIENT_POINTS", "玩家积分余额不足");
  if (balance > 0xffffffff) throw conflict("BALANCE_LIMIT", "玩家余额超过系统上限");

  return {
    operation_id: newId(),
    player_id: player.player_id,
    points,
    points_delta: delta,
    balance_after: balance,
    admin_daily_granted: daily.granted + Math.max(0, delta),
    admin_daily_deducted: daily.deducted + Math.max(0, -delta),
    admin_daily_limit: limit,
  };
}

// 升级前的积分操作未区分公开原因与内部说明。后台仍保留旧文案，祈愿等普通操作沿用原原因。
function adminOperation(op, entry = op) {
  const delta = Number(op.points_delta ?? entry?.delta ?? 0);
  const points = op.kind === "admin_grant" || op.kind === "admin_deduct" || delta !== 0;
  const legacy = points && op.internal_note == null;
  return {
    operation_id: op.operation_id,
    kind: op.kind ?? null,
    points_delta: delta,
    admin_id: op.admin_id || null,
    reason: legacy ? "" : op.reason || "",
    internal_note: legacy ? op.reason || "" : op.internal_note || "",
    balance_before: entry?.balance_before == null ? null : Number(entry.balance_before),
    balance_after: entry?.balance_after == null ? null : Number(entry.balance_after),
    status: op.status ?? null,
    created_at: op.created_at,
  };
}

// 以流水为准，关联操作缺失时仍保留原操作编号、入账时间和变动金额。
function adminLedgerEntry(entry, op = {}) {
  return {
    ...adminOperation(op, entry),
    ledger_id: entry.ledger_id,
    operation_id: entry.operation_id,
    delta: Number(entry.delta),
    created_at: entry.created_at,
  };
}

async function listOperations(repo, limit, playerId) {
  const items = await repo.listOperations(
    parseLimit(limit, 50),
    String(playerId || "")
  );
  return { items };
}

module.exports = {
  getAdminMe,
  searchPlayers,
  getPlayerDetail,
  deletePlayer,
  grantPoints: (repo, admin, input) => adjustPoints(repo, admin, input, "admin_grant"),
  deductPoints: (repo, admin, input) => adjustPoints(repo, admin, input, "admin_deduct"),
  settlePoints,
  adminOperation,
  adminLedgerEntry,
  listOperations,
};
