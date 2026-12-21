const { ASCII, parseJson } = require("../../core/database");
const { AppError, conflict } = require("../../lib/errors");
const { initialGrant, changeCommand, settle, replay } = require("./service");

const RESOURCE_PREFIX = "resource.";

// 登录和绑定只读当前库存。旧账号、已耗尽的物品都不按新手配置补发。
const INVENTORY_COLUMN = `(
  SELECT JSON_OBJECTAGG(SUBSTRING(inv.item_id, ${RESOURCE_PREFIX.length + 1}), inv.quantity)
    FROM game_inventory inv
   WHERE inv.player_id = p.player_id
     AND inv.item_id LIKE _ascii'${RESOURCE_PREFIX}%'
     AND inv.quantity > 0
) AS inventory`;

function catalogError(reason) {
  if (reason === "player_init") {
    return new AppError(503, "INITIAL_INVENTORY_UNAVAILABLE", "初始资源配置不完整，请稍后重试");
  }
  if (reason === "wish") {
    return new AppError(503, "WISH_CATALOG_UNAVAILABLE", "祈愿物品目录不完整，请稍后重试");
  }
  return new AppError(503, "ASSET_CATALOG_UNAVAILABLE", "物品目录不完整，请稍后重试");
}

// 同一玩家的所有写操作均持有玩家行锁。库存、资产流水和业务结果使用调用方的事务。
async function persist(conn, entry, hash) {
  const { player_id: playerId, changes } = entry;
  const credits = [];
  for (const { id, delta, before } of changes) {
    const item = RESOURCE_PREFIX + id;
    if (delta > 0) {
      credits.push([playerId, item, delta]);
      continue;
    }
    const [update] = await conn.query(
      `UPDATE game_inventory SET quantity = quantity - ?
        WHERE player_id = ${ASCII} AND item_id = ${ASCII} AND quantity = ?`,
      [-delta, playerId, item, before]
    );
    if (update.affectedRows !== 1) throw conflict("INVENTORY_CHANGED", "库存已变更，请重试");
  }
  if (credits.length) {
    try {
      await conn.query(
        `INSERT INTO game_inventory (player_id, item_id, quantity) VALUES ? AS award
         ON DUPLICATE KEY UPDATE quantity = game_inventory.quantity + award.quantity`,
        [credits]
      );
    } catch (err) {
      if (err.code === "ER_NO_REFERENCED_ROW_2") throw catalogError(entry.reason);
      throw err;
    }
  }
  await conn.query(
    `INSERT INTO game_asset_ledger
       (operation_id, player_id, request_key, request_hash, reason, changes_json, created_at)
     VALUES (?, ?, ?, ?, ?, ?, ?)`,
    [entry.operation_id, playerId, entry.request_key, hash, entry.reason, JSON.stringify(changes),
      new Date(entry.created_at)]
  );
}

async function grantInitial(conn, playerId, resources) {
  const { inventory, entry, hash } = initialGrant(playerId, resources);
  if (entry) await persist(conn, entry, hash);
  return inventory;
}

function toEntry(row) {
  return {
    operation_id: row.operation_id, player_id: row.player_id, request_key: row.request_key,
    reason: row.reason, changes: parseJson(row.changes_json), created_at: row.created_at.toISOString(),
  };
}

async function ledgerRows(conn, playerId, requestKey, limit) {
  const [rows] = await conn.query(
    `SELECT operation_id, player_id, request_key, request_hash, reason, changes_json, created_at
       FROM game_asset_ledger WHERE player_id = ${ASCII}
         ${requestKey ? "AND request_key = " + ASCII : ""}
       ORDER BY ledger_id DESC LIMIT ?`,
    requestKey ? [playerId, requestKey, limit] : [playerId, limit]
  );
  return rows;
}

function createInventoryMysql({ withTx }, lockPlayer) {
  async function transact(identity, command, { prepare, saveResult } = {}) {
    const { playerId } = identity;
    return withTx(async conn => {
      await lockPlayer(conn, identity, false);
      // 旧版祈愿只有业务订单。即使新流水为空，已完成的请求也不能再次扣费。
      const [orders] = await conn.query(
        `SELECT request_hash, result_json FROM game_operations
          WHERE actor_type = 'player' AND actor_id = ${ASCII} AND request_key = ${ASCII}`,
        [playerId, command.requestKey]
      );
      const [items] = await conn.query(
        `SELECT item_id, quantity FROM game_inventory
          WHERE player_id = ${ASCII} AND item_id LIKE _ascii'resource.%' FOR UPDATE`,
        [playerId]
      );
      const current = Object.fromEntries(items.filter(row => row.quantity > 0)
        .map(row => [row.item_id.slice(RESOURCE_PREFIX.length), Number(row.quantity)]));
      if (orders.length) {
        return replay(command, orders[0].request_hash, parseJson(orders[0].result_json), current);
      }
      const [prior] = await ledgerRows(conn, playerId, command.requestKey, 1);
      if (prior) {
        // 应有业务订单但缺失时拒绝继续，避免将资产流水误当作抽奖结果。
        return replay(command, prior.request_hash, saveResult ? null : toEntry(prior), current);
      }
      // 业务状态在锁内读取，已完成订单不受当前配置和进度影响。
      if (prepare) command = await prepare(conn);
      // 先确认整个奖池均可发，防止缺失的物品改变实际概率。
      if (command.items.length) {
        const [catalog] = await conn.query(
          `SELECT item_id FROM game_items WHERE item_id IN (${command.items.map(() => ASCII).join(", ")})`,
          command.items
        );
        if (catalog.length !== command.items.length) throw catalogError(command.reason);
      }
      const { inventory, entry, result } = settle(playerId, command, current);
      await persist(conn, entry, command.hash);
      if (saveResult) await saveResult(conn, result);
      return { result, inventory };
    });
  }

  return {
    transact,
    async changeInventory(identity, input) {
      return transact(identity, changeCommand(input));
    },
    async getInventory(identity) {
      return withTx(async conn => {
        const { inventory, balance } = await lockPlayer(conn, identity, true);
        return { inventory, balance };
      });
    },
    async inventoryHistory(identity, { limit = 20, requestKey = null } = {}) {
      return withTx(async conn => {
        await lockPlayer(conn, identity, false);
        const rows = await ledgerRows(conn, identity.playerId, requestKey, limit);
        return { items: rows.map(toEntry) };
      });
    },
  };
}

module.exports = { createInventoryMysql, INVENTORY_COLUMN, grantInitial };
