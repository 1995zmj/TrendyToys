const { drawPool, wishCommand } = require("./service");

function createWishMemory({ operations }, currentPlayer, transact) {
  const matches = (op, playerId, poolId) => op.player_id === playerId && op.reason === "wish" &&
    op.kind === "item_use" && op.status === "completed" && (!poolId || op.result_json.pool_id === poolId);

  function progress(playerId, poolId) {
    for (let i = operations.length - 1; i >= 0; i--) {
      if (matches(operations[i], playerId, poolId)) return operations[i].result_json.pity_after;
    }
    return 0;
  }

  return {
    async drawWish(identity, request) {
      const { playerId } = identity;
      return transact(identity, request, {
        prepare() {
          const pool = drawPool(request);
          return wishCommand(request, pool, pool.info.pity_count ? progress(playerId, pool.info.pool_id) : 0);
        },
        saveResult(result) {
          operations.push({
            operation_id: result.operation_id, player_id: playerId, actor_type: "player", actor_id: playerId,
            request_key: request.requestKey, request_hash: request.hash, kind: "item_use",
            item_id: "resource." + result.cost_id, quantity: result.cost, points_delta: 0, reason: "wish",
            status: "completed", result_json: result, created_at: new Date(result.created_at),
          });
        },
      });
    },

    async wishHistory(identity, { limit, requestKey, poolId }) {
      const player = currentPlayer(identity);
      const items = operations.filter(op => matches(op, player.player_id, poolId) &&
        (!requestKey || op.request_key === requestKey)).slice(-limit).reverse().map(op => op.result_json);
      return {
        items: structuredClone(items), inventory: { ...player.inventory },
        ...(poolId && { pity_after: progress(player.player_id, poolId) }),
      };
    },
  };
}

module.exports = { createWishMemory };
