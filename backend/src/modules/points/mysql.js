const { ASCII } = require("../../core/database");
const { pointsPage } = require("./service");

function createPointsMysql({ withTx }, lockPlayer) {
  return {
    async pointsHistory(identity, { limit, before }) {
      return withTx(async conn => {
        const { balance } = await lockPlayer(conn, identity, false);
        // 仅转换输出字段。游标比较和排序均使用原始 BIGINT UNSIGNED 列。
        const [rows] = await conn.query(
          `SELECT CAST(l.ledger_id AS CHAR) AS ledger_id, l.delta, l.balance_before, l.balance_after,
                  l.created_at, CASE WHEN o.internal_note IS NOT NULL THEN o.reason ELSE '' END AS reason
             FROM game_point_ledger l
             LEFT JOIN game_operations o ON o.operation_id = l.operation_id AND o.player_id = l.player_id
            WHERE l.player_id = ${ASCII}
              ${before ? "AND l.ledger_id < CAST(? AS UNSIGNED)" : ""}
            ORDER BY l.ledger_id DESC LIMIT ?`,
          before ? [identity.playerId, before, limit + 1] : [identity.playerId, limit + 1]
        );
        return pointsPage(balance, rows, limit);
      });
    },
  };
}

module.exports = { createPointsMysql };
