const { ASCII, parseJson } = require("../../core/database");
const { drawPool, wishCommand } = require("./service");

// 沿用玩家行锁与已有的按玩家、流水号索引。同毫秒提交、跨请求和跨版本都按同一池的末笔订单续算。
async function progress(conn, playerId, poolId) {
  const [rows] = await conn.query(
    "SELECT o.result_json FROM game_asset_ledger l JOIN game_operations o ON o.operation_id = l.operation_id " +
    "WHERE l.player_id = " + ASCII + " AND l.reason = 'wish' AND o.status = 'completed' " +
    "AND o.result_json->>'$.pool_id' = ? ORDER BY l.ledger_id DESC LIMIT 1",
    [playerId, poolId]
  );
  if (!rows.length) return 0;
  const misses = parseJson(rows[0].result_json)?.pity_after;
  if (!Number.isSafeInteger(misses) || misses < 0) throw new Error("祈愿订单保底进度无效");
  return misses;
}

function createWishMysql({ withTx }, lockPlayer, transact) {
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
             ) VALUES (?, 'player', ?, ?, ?, ?, 'item_use', ?, ?, 0, 'wish', 'completed', ?)`,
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
        if (requestKey) args.push(requestKey);
        if (poolId) args.push(poolId);
        const [rows] = await conn.query(
          `SELECT o.result_json FROM game_operations o
             LEFT JOIN game_asset_ledger l ON l.operation_id = o.operation_id
            WHERE o.player_id = ${ASCII} AND o.actor_type = 'player' AND o.kind = 'item_use'
              AND o.reason = 'wish' AND o.status = 'completed'
              ${requestKey ? "AND o.request_key = " + ASCII : ""}
              ${poolId ? "AND o.result_json->>'$.pool_id' = ?" : ""}
            ORDER BY l.ledger_id DESC, o.created_at DESC, o.operation_id DESC LIMIT ?`,
          [...args, limit]
        );
        return {
          items: rows.map(row => parseJson(row.result_json)), inventory,
          ...(poolId && { pity_after: await progress(conn, identity.playerId, poolId) }),
        };
      });
    },
  };
}

module.exports = { createWishMysql };
