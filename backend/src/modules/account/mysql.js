const { newId } = require("../../lib/ids");
const { newDisplayName } = require("../../lib/displayName");
const { requirePlayer } = require("../../core/player");
const {
  GUEST_ISSUER, guestAlreadyBound, platformAlreadyBound, requireActiveGuest, needsBinding,
} = require("./binding");
const { ASCII, parseJson } = require("../../core/database");
const { INVENTORY_COLUMN, grantInitial } = require("../inventory/mysql");

function createAccountMysql({ pool, withTx }, initialInventory) {
  async function lookupIdentity(issuer, subject, queryable = pool, includeInventory = true) {
    const [rows] = await queryable.query(
      `SELECT p.player_id, p.display_name, p.status,
              COALESCE(a.balance, 0) AS balance,
              i.issuer = ${ASCII} AND EXISTS (
                SELECT 1 FROM game_player_identities b
                 WHERE b.player_id = i.player_id AND b.issuer <> i.issuer
              ) AS guest_bound${includeInventory ? ", " + INVENTORY_COLUMN : ""}
         FROM game_player_identities i
         JOIN game_players p ON p.player_id = i.player_id
         LEFT JOIN game_point_accounts a ON a.player_id = p.player_id
        WHERE i.issuer = ${ASCII} AND i.subject = ?
        LIMIT 1`,
      [GUEST_ISSUER, issuer, subject]
    );
    const row = rows[0];
    if (!row) return null;
    if (Number(row.guest_bound)) throw guestAlreadyBound(401);
    return {
      player_id: row.player_id,
      display_name: row.display_name,
      status: row.status,
      balance: Number(row.balance),
      ...(includeInventory && { inventory: parseJson(row.inventory) || {} }),
      is_new: false,
    };
  }

  // 和绑定共用玩家行锁。等锁后重新检查游客是否已绑定、平台身份是否仍属于该玩家。
  async function lockPlayer(conn, { playerId, issuer, subject }, includeInventory) {
    const [rows] = await conn.query(
      `SELECT player_id, status FROM game_players WHERE player_id = ${ASCII} FOR UPDATE`,
      [playerId]
    );
    requirePlayer(rows[0], playerId);
    return requirePlayer(await lookupIdentity(issuer, subject, conn, includeInventory), playerId);
  }

  return {
    lockPlayer,
    async getPlayerByIdentity(issuer, subject, { includeInventory = false } = {}) {
      return lookupIdentity(issuer, subject, pool, includeInventory);
    },

    async bindGuestIdentity({ guestSubject, issuer, subject }) {
      return withTx(async (conn) => {
        // 只锁玩家行。保留游客映射用于校验重试，身份表只需 SELECT、INSERT。
        const [players] = await conn.query(
          `SELECT p.player_id, p.status
             FROM game_players p
            WHERE p.player_id = (
              SELECT player_id FROM game_player_identities
               WHERE issuer = ${ASCII} AND subject = ?
            )
            FOR UPDATE`,
          [GUEST_ISSUER, guestSubject]
        );
        const player = players[0];
        requireActiveGuest(player);

        // 拿到锁后再读，保证能看见同一玩家的上一次绑定提交。
        const [bindings] = await conn.query(
          `SELECT issuer, subject FROM game_player_identities
            WHERE player_id = ${ASCII} AND issuer <> ${ASCII}
            LIMIT 1`,
          [player.player_id, GUEST_ISSUER]
        );
        if (needsBinding(bindings[0], issuer, subject)) {
          try {
            // 不同玩家争用同一平台身份时，由 (issuer, subject) 主键仲裁。
            await conn.query(
              `INSERT INTO game_player_identities (issuer, subject, player_id)
               VALUES (${ASCII}, ?, ${ASCII})`,
              [issuer, subject, player.player_id]
            );
          } catch (err) {
            if (err.code === "ER_DUP_ENTRY") throw platformAlreadyBound();
            throw err;
          }
        }
        // 若绑定曾等待同一玩家的资产事务，取得锁后再读取已提交的最新库存。
        return requirePlayer(await lookupIdentity(issuer, subject, conn, true), player.player_id);
      });
    },

    async provisionPlayer({ issuer, subject, displayName }) {
      try {
        return await withTx(async (conn) => {
          // 唯一键 (issuer, subject) 负责并发去重；不用 FOR UPDATE，
          // 否则 game_app 需要额外的 UPDATE/LOCK TABLES 权限。
          const existing = await lookupIdentity(issuer, subject, conn);
          if (existing) return existing;

          const playerId = newId();
          const name = newDisplayName({ issuer, playerId, providedName: displayName });
          await conn.query(
            `INSERT INTO game_players (player_id, display_name)
             VALUES (${ASCII}, ?)`,
            [playerId, name]
          );
          await conn.query(
            `INSERT INTO game_player_identities (issuer, subject, player_id)
             VALUES (${ASCII}, ?, ${ASCII})`,
            [issuer, subject, playerId]
          );
          await conn.query(
            `INSERT INTO game_point_accounts (player_id, balance)
             VALUES (${ASCII}, 0)`,
            [playerId]
          );
          const inventory = await grantInitial(conn, playerId, initialInventory);
          return {
            player_id: playerId,
            display_name: name,
            status: "active",
            balance: 0,
            inventory,
            is_new: true,
          };
        });
      } catch (err) {
        if (err && err.code === "ER_DUP_ENTRY") {
          const existing = await lookupIdentity(issuer, subject);
          if (existing) return existing;
        }
        throw err;
      }
    },
  };
}

module.exports = { createAccountMysql };
