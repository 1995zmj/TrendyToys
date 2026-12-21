const { loadInitialInventory } = require("../lib/playerInit");
const { createDatabase } = require("../core/database");
const { createAdminMysql } = require("../admin/mysql");
const { createAccountMysql } = require("../modules/account/mysql");
const { createInventoryMysql } = require("../modules/inventory/mysql");
const { createPointsMysql } = require("../modules/points/mysql");
const { createWishMysql } = require("../modules/wish/mysql");

function createMysqlRepository(dbConfig, gmConfig = {}, initialInventory = loadInitialInventory()) {
  const db = createDatabase(dbConfig, gmConfig);
  const { lockPlayer, ...account } = createAccountMysql(db, initialInventory);
  const { transact, ...inventory } = createInventoryMysql(db, lockPlayer);
  return {
    ping: db.ping,
    close: db.close,
    ...account,
    ...inventory,
    ...createPointsMysql(db, lockPlayer),
    ...createWishMysql(db, lockPlayer, transact),
    ...createAdminMysql(db),
  };
}

module.exports = { createMysqlRepository };
