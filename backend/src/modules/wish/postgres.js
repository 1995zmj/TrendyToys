const { drawPool, wishCommand } = require("./service");

// 沿用玩家行锁与已有的按玩家、流水号索引。同毫秒提交、跨请求和跨版本都按同一池的末笔订单续算。
async function progress(conn, playerId, poolId) {
  const { rows } = await conn.query(
    "SELECT o.result_json FROM game_asset_ledger l JOIN game_operations o ON o.operation_id = l.operation_id " +
    "WHERE l.player_id = $1 AND o.player_id = l.player_id AND l.reason = 'wish' AND o.status = 'completed' " +
    "AND o.result_json->>'pool_id' = $2 ORDER BY l.ledger_id DESC LIMIT 1",
    [playerId, poolId]
  );
  if (!rows.length) return 0;
  const misses = rows[0].result_json?.pity_after;
  if (!Number.isSafeInteger(misses) || misses < 0) throw new Error("祈愿订单保底进度无效");
  return misses;
}

function createWishPostgres({ withTx }, lockPlayer, transact) {
  return {
    async drawWish(identity, request) {
      const { playerId } = identity;
      return transact(identity, request, {
        async prepare(conn) {
          const pool = drawPool(request);
          const misses = pool.info.pity_count ? await progress(conn, playerId, pool.info.pool_id) : 0;
          return wishCommand(request, pool, misses);
        },
        async saveResult(conn, result) {
          await conn.query(
            `INSERT INTO game_operations (
               operation_id, actor_type, actor_id, request_key, request_hash, player_id,
               kind, item_id, quantity, points_delta, reason, status, result_json
             ) VALUES ($1, 'player', $2, $3, $4, $5, 'item_use', $6, $7, 0, 'wish', 'completed', $8)`,
            [result.operation_id, playerId, request.requestKey, request.hash, playerId,
              "resource." + result.cost_id, result.cost, JSON.stringify(result)]
          );
        },
      });
    },

    async wishHistory(identity, { limit, requestKey, poolId }) {
      return withTx(async conn => {
        const { inventory } = await lockPlayer(conn, identity, true);
        const args = [identity.playerId];
        const filters = [];
        if (requestKey) filters.push("AND o.request_key = $" + args.push(requestKey));
        if (poolId) filters.push("AND o.result_json->>'pool_id' = $" + args.push(poolId));
        const { rows } = await conn.query(
          `SELECT o.result_json FROM game_operations o
             LEFT JOIN game_asset_ledger l ON l.operation_id = o.operation_id AND l.player_id = o.player_id
            WHERE o.player_id = $1 AND o.actor_type = 'player' AND o.kind = 'item_use'
              AND o.reason = 'wish' AND o.status = 'completed'
              ${filters.join(" ")}
            ORDER BY l.ledger_id DESC NULLS LAST, o.created_at DESC, o.operation_id DESC LIMIT $${args.length + 1}`,
          [...args, limit]
        );
        return {
          items: rows.map(row => row.result_json), inventory,
          ...(poolId && { pity_after: await progress(conn, identity.playerId, poolId) }),
        };
      });
    },
  };
}

module.exports = { createWishPostgres };
