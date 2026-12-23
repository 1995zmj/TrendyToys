const { newId } = require("../../lib/ids");
const { newDisplayName } = require("../../lib/displayName");
const { requirePlayer } = require("../../core/player");
const {
  GUEST_ISSUER, guestAlreadyBound, platformAlreadyBound, requireActiveGuest, needsBinding,
} = require("./binding");
const { INVENTORY_COLUMN, grantInitial } = require("../inventory/postgres");

function createAccountPostgres({ pool, withTx }, initialInventory) {
  async function lookupIdentity(issuer, subject, queryable = pool, includeInventory = true) {
    const { rows } = await queryable.query(
      `SELECT p.player_id, p.display_name, p.status,
              COALESCE(a.balance, 0) AS balance,
              i.issuer = $1 AND EXISTS (
                SELECT 1 FROM game_player_identities b
                 WHERE b.player_id = i.player_id AND b.issuer <> i.issuer
              ) AS guest_bound${includeInventory ? ", " + INVENTORY_COLUMN : ""}
         FROM game_player_identities i
         JOIN game_players p ON p.player_id = i.player_id
         LEFT JOIN game_point_accounts a ON a.player_id = p.player_id
        WHERE i.issuer = $2 AND i.subject = $3
        LIMIT 1`,
      [GUEST_ISSUER, issuer, subject]
    );
    const row = rows[0];
    if (!row) return null;
    if (row.guest_bound) throw guestAlreadyBound(401);
    return {
      player_id: row.player_id,
      display_name: row.display_name,
      status: row.status,
      balance: Number(row.balance),
      ...(includeInventory && { inventory: row.inventory || {} }),
      is_new: false,
    };
  }

  // 和绑定共用玩家行锁。等锁后重新检查游客是否已绑定、平台身份是否仍属于该玩家。
  async function lockPlayer(conn, { playerId, issuer, subject }, includeInventory) {
    const { rows } = await conn.query(
      `SELECT player_id, status FROM game_players WHERE player_id = $1 FOR UPDATE`,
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
        const { rows: players } = await conn.query(
          `SELECT p.player_id, p.status
             FROM game_players p
            WHERE p.player_id = (
              SELECT player_id FROM game_player_identities
               WHERE issuer = $1 AND subject = $2
            )
            FOR UPDATE`,
          [GUEST_ISSUER, guestSubject]
        );
        const player = players[0];
        requireActiveGuest(player);

        // 拿到锁后再读，保证能看见同一玩家的上一次绑定提交。
        const { rows: bindings } = await conn.query(
          `SELECT issuer, subject FROM game_player_identities
            WHERE player_id = $1 AND issuer <> $2
            LIMIT 1`,
          [player.player_id, GUEST_ISSUER]
        );
        if (needsBinding(bindings[0], issuer, subject)) {
          try {
            // 不同玩家争用同一平台身份时，由 (issuer, subject) 主键仲裁。
            await conn.query(
              `INSERT INTO game_player_identities (issuer, subject, player_id)
               VALUES ($1, $2, $3)`,
              [issuer, subject, player.player_id]
            );
          } catch (err) {
            if (err.code === "23505") throw platformAlreadyBound();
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
          // 由 (issuer, subject) 唯一键处理并发建号；冲突后须先回滚再读已提交的玩家。
          const existing = await lookupIdentity(issuer, subject, conn);
          if (existing) return existing;

          const playerId = newId();
          const name = newDisplayName({ issuer, playerId, providedName: displayName });
          await conn.query(
            `INSERT INTO game_players (player_id, display_name)
             VALUES ($1, $2)`,
            [playerId, name]
          );
          await conn.query(
            `INSERT INTO game_player_identities (issuer, subject, player_id)
             VALUES ($1, $2, $3)`,
            [issuer, subject, playerId]
          );
          await conn.query(
            `INSERT INTO game_point_accounts (player_id, balance)
             VALUES ($1, 0)`,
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
        if (err && err.code === "23505") {
          const existing = await lookupIdentity(issuer, subject);
          if (existing) return existing;
        }
        throw err;
      }
    },
  };
}

module.exports = { createAccountPostgres };
