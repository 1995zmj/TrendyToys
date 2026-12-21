const { initialGrant, changeCommand, settle, replay } = require("./service");

function record(state, hash, entry, result) {
  const key = `player:${entry.player_id}:${entry.request_key}`;
  state.requestKeys.set(key, { hash, result });
  state.assetLedger.push(entry);
}

function grantInitial(state, playerId, resources) {
  const { inventory, entry, hash } = initialGrant(playerId, resources);
  if (entry) record(state, hash, entry, entry);
  return inventory;
}

function createInventoryMemory(state, currentPlayer) {
  // 校验、结算和提交之间不让出事件循环。对外返回副本，避免修改已保存的流水。
  function transact(identity, command, { prepare, saveResult } = {}) {
    const player = currentPlayer(identity);
    const key = `player:${identity.playerId}:${command.requestKey}`;
    const existing = state.requestKeys.get(key);
    if (existing) return structuredClone(replay(command, existing.hash, existing.result, player.inventory));

    if (prepare) command = prepare();
    const { result, entry, inventory } = settle(player.player_id, command, player.inventory);
    if (saveResult) saveResult(result);
    record(state, command.hash, entry, result);
    player.inventory = inventory;
    return structuredClone({ result, inventory });
  }

  return {
    transact,
    async changeInventory(identity, input) {
      return transact(identity, changeCommand(input));
    },
    async getInventory(identity) {
      const { inventory, balance } = currentPlayer(identity);
      return { inventory: { ...inventory }, balance };
    },
    async inventoryHistory(identity, { limit = 20, requestKey = null } = {}) {
      const player = currentPlayer(identity);
      const items = state.assetLedger.filter(entry => entry.player_id === player.player_id &&
        (!requestKey || entry.request_key === requestKey)).slice(-limit).reverse();
      return { items: structuredClone(items) };
    },
  };
}

module.exports = { createInventoryMemory, grantInitial };
