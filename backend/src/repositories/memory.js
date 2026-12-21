const { loadInitialInventory } = require("../lib/playerInit");
const { createAdminMemory } = require("../admin/memory");
const { createAccountMemory } = require("../modules/account/memory");
const { createInventoryMemory } = require("../modules/inventory/memory");
const { createPointsMemory } = require("../modules/points/memory");
const { createWishMemory } = require("../modules/wish/memory");

function seedPlayers() {
  const now = new Date();
  return [
    {
      player_id: "11111111-1111-4111-8111-111111111111",
      display_name: "测试玩家A",
      status: "active",
      created_at: now,
      balance: 100,
    },
    {
      player_id: "22222222-2222-4222-8222-222222222222",
      display_name: "测试玩家B",
      status: "active",
      created_at: now,
      balance: 0,
    },
    {
      player_id: "33333333-3333-4333-8333-333333333333",
      display_name: "测试玩家C",
      status: "active",
      created_at: now,
      balance: 500,
    },
    {
      player_id: "44444444-4444-4444-8444-444444444444",
      display_name: "已封禁玩家",
      status: "blocked",
      created_at: now,
      balance: 0,
    },
  ];
}

function createMemoryRepository(initialInventory = loadInitialInventory()) {
  const players = seedPlayers();
  const state = {
    players, identities: new Map(), operations: [], ledger: [], assetLedger: [], requestKeys: new Map(),
    findPlayer: id => players.find(player => player.player_id === id) || null,
  };
  const { currentPlayer, ...account } = createAccountMemory(state, initialInventory);
  const { transact, ...inventory } = createInventoryMemory(state, currentPlayer);
  return {
    async ping() { return true; },
    async close() {},
    ...account,
    ...inventory,
    ...createPointsMemory(state, currentPlayer),
    ...createWishMemory(state, currentPlayer, transact),
    ...createAdminMemory(state),
  };
}

module.exports = { createMemoryRepository };
