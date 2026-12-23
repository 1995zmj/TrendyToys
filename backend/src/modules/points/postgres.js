const { pointsPage } = require("./service");

function createPointsPostgres({ withTx }, lockPlayer) {
  return {
    async pointsHistory(identity, { limit, before }) {
      return withTx(async conn => {
        const { balance } = await lockPlayer(conn, identity, false);
        // 旧版客户端可传入无符号 64 位游标。超过 PostgreSQL bigint 上限时，全部流水都在它之前。
        const bounded = before && BigInt(before) <= 0x7fffffffffffffffn;
        const { rows } = await conn.query(
          `SELECT l.ledger_id::text AS ledger_id, l.delta, l.balance_before, l.balance_after,
                  l.created_at, CASE WHEN o.internal_note IS NOT NULL THEN o.reason ELSE '' END AS reason
             FROM game_point_ledger l
             LEFT JOIN game_operations o ON o.operation_id = l.operation_id AND o.player_id = l.player_id
            WHERE l.player_id = $1
              ${bounded ? "AND l.ledger_id < $2" : ""}
            ORDER BY l.ledger_id DESC LIMIT ${bounded ? "$3" : "$2"}`,
          bounded ? [identity.playerId, before, limit + 1] : [identity.playerId, limit + 1]
        );
        return pointsPage(balance, rows, limit);
      });
    },
  };
}

module.exports = { createPointsPostgres };
