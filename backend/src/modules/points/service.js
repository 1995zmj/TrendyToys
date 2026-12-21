const { badRequest } = require("../../lib/errors");

function pointsQuery(params) {
  for (const key of params.keys()) {
    if (!["limit", "before"].includes(key) || params.getAll(key).length !== 1) {
      throw badRequest("INVALID_REQUEST", "查询参数无效");
    }
  }
  const limit = params.get("limit") ?? "5";
  if (!/^[1-9]\d?$/.test(limit) || Number(limit) > 50) {
    throw badRequest("INVALID_REQUEST", "limit 必须为 1 到 50 的整数");
  }
  const before = params.get("before");
  if (before !== null && (!/^[1-9]\d{0,19}$/.test(before) || BigInt(before) > 0xffffffffffffffffn)) {
    throw badRequest("INVALID_REQUEST", "before 必须为有效的积分流水号");
  }
  return { limit: Number(limit), before };
}

// 多读一行判断是否还有下一页。仅返回玩家可见字段，流水号始终用字符串传输。
function pointsPage(balance, rows, limit) {
  const items = rows.slice(0, limit).map(row => ({
    ledger_id: String(row.ledger_id),
    delta: Number(row.delta),
    balance_before: Number(row.balance_before),
    balance_after: Number(row.balance_after),
    reason: typeof row.reason === "string" ? row.reason.trim() : "",
    created_at: row.created_at.toISOString(),
  }));
  return { balance, items, next_before: rows.length > limit ? items.at(-1).ledger_id : null };
}

module.exports = { pointsQuery, pointsPage };
