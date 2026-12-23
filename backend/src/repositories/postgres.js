const { loadInitialInventory } = require("../lib/playerInit");
const { createDatabase } = require("../core/database");
const { createAdminPostgres } = require("../admin/postgres");
const { createAccountPostgres } = require("../modules/account/postgres");
const { createInventoryPostgres } = require("../modules/inventory/postgres");
const { createPointsPostgres } = require("../modules/points/postgres");
const { createWishPostgres } = require("../modules/wish/postgres");

function createPostgresRepository(dbConfig, gmConfig = {}, initialInventory = loadInitialInventory()) {
  const db = createDatabase(dbConfig, gmConfig);
  const { lockPlayer, ...account } = createAccountPostgres(db, initialInventory);
  const { transact, ...inventory } = createInventoryPostgres(db, lockPlayer);
  return {
    ping: db.ping,
    close: db.close,
    ...account,
    ...inventory,
    ...createPointsPostgres(db, lockPlayer),
    ...createWishPostgres(db, lockPlayer, transact),
    ...createAdminPostgres(db),
  };
}

module.exports = { createPostgresRepository };
