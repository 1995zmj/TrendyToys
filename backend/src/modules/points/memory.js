const { pointsPage } = require("./service");

function createPointsMemory({ ledger, operations }, currentPlayer) {
  return {
    async pointsHistory(identity, { limit, before }) {
      const player = currentPlayer(identity);
      const cursor = before == null ? null : BigInt(before);
      const rows = [];
      const pending = new Map();
      for (let i = ledger.length - 1; i >= 0 && rows.length <= limit; i--) {
        const row = ledger[i];
        if (row.player_id !== player.player_id || (cursor !== null && BigInt(row.ledger_id) >= cursor)) continue;
        const item = { ...row, reason: "" };
        rows.push(item);
        if (rows.length <= limit && row.operation_id) pending.set(row.operation_id, item);
      }
      // 只关联本页的操作，不修改原始流水。缺失或玩家不符的操作保留空原因。
      for (let i = operations.length - 1; i >= 0 && pending.size; i--) {
        const op = operations[i];
        if (op.player_id !== player.player_id) continue;
        const item = pending.get(op.operation_id);
        if (!item) continue;
        // 没有分类标记的历史原因可能含有内部说明。
        if (typeof op.internal_note === "string") item.reason = op.reason;
        pending.delete(op.operation_id);
      }
      return pointsPage(player.balance, rows, limit);
    },
  };
}

module.exports = { createPointsMemory };
