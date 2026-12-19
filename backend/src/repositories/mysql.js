const mysql = require("mysql2/promise");
const { AppError } = require("../lib/errors");
const { newId } = require("../lib/ids");
const { newDisplayName } = require("../lib/displayName");
const { loadInitialInventory } = require("../lib/playerInit");
const {
  GUEST_ISSUER,
  guestAlreadyBound,
  platformAlreadyBound,
  requireActiveGuest,
  needsBinding,
} = require("./guestBinding");

const MAX_UNSIGNED_INT = 4294967295;

// IDs and request keys use ascii_bin. A utf8mb4 connection parameter must be
// converted before comparison or MySQL raises "Illegal mix of collations".
const ASCII = "CONVERT(? USING ascii) COLLATE ascii_bin";
const RESOURCE_PREFIX = "resource.";

// 登录和绑定只读当前库存。旧账号、已耗尽的物品都不按新手配置补发。
const INVENTORY_COLUMN = `(
  SELECT JSON_OBJECTAGG(SUBSTRING(inv.item_id, ${RESOURCE_PREFIX.length + 1}), inv.quantity)
    FROM game_inventory inv
   WHERE inv.player_id = p.player_id
     AND inv.item_id LIKE _ascii'${RESOURCE_PREFIX}%'
     AND inv.quantity > 0
) AS inventory`;

function parseJson(value) {
  if (value === null || value === undefined) return null;
  if (typeof value === "object") return value;
  try {
    return JSON.parse(value);
  } catch {
    return null;
  }
}

function createMysqlRepository(dbConfig, gmConfig = {}, initialInventory = loadInitialInventory()) {
  const pool = mysql.createPool({
    host: dbConfig.host,
    port: dbConfig.port,
    user: dbConfig.user,
    password: dbConfig.password,
    database: dbConfig.database,
    waitForConnections: true,
    connectionLimit: dbConfig.connectionLimit,
    connectTimeout: dbConfig.connectTimeout,
    timezone: "Z",
    charset: "utf8mb4",
    supportBigNumbers: true,
    multipleStatements: false,
  });

  const gmPool =
    gmConfig.user && gmConfig.password
      ? mysql.createPool({
          host: dbConfig.host,
          port: dbConfig.port,
          user: gmConfig.user,
          password: gmConfig.password,
          database: dbConfig.database,
          waitForConnections: true,
          connectionLimit: 2,
          connectTimeout: dbConfig.connectTimeout,
          timezone: "Z",
          charset: "utf8mb4",
          supportBigNumbers: true,
          multipleStatements: false,
        })
      : null;

  async function withGmTx(fn) {
    if (!gmPool) {
      throw new AppError(503, "GM_NOT_CONFIGURED", "GM 删除账号未配置");
    }
    const conn = await gmPool.getConnection();
    try {
      await conn.beginTransaction();
      const result = await fn(conn);
      await conn.commit();
      return result;
    } catch (err) {
      try {
        await conn.rollback();
      } catch {
        // ignore rollback failure
      }
      throw err;
    } finally {
      conn.release();
    }
  }

  async function withTx(fn) {
    const conn = await pool.getConnection();
    try {
      await conn.query(
        "SET SESSION TRANSACTION ISOLATION LEVEL READ COMMITTED"
      );
      await conn.beginTransaction();
      const result = await fn(conn);
      await conn.commit();
      return result;
    } catch (err) {
      try {
        await conn.rollback();
      } catch {
        // ignore rollback failure
      }
      throw err;
    } finally {
      conn.release();
    }
  }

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

  async function findOperationByRequestKey(adminId, requestKey) {
    const [rows] = await pool.query(
      `SELECT operation_id, request_hash, result_json
         FROM game_operations
        WHERE actor_type = 'admin'
          AND actor_id = ${ASCII}
          AND request_key = ${ASCII}
        LIMIT 1`,
      [adminId, requestKey]
    );
    return rows[0] || null;
  }

  return {
    async ping() {
      await pool.query("SELECT 1");
      return true;
    },

    async close() {
      await pool.end();
      if (gmPool) {
        await gmPool.end();
      }
    },

    async deletePlayer(playerId) {
      return withGmTx(async (conn) => {
        const [rows] = await conn.query(
          `SELECT player_id, display_name
             FROM game_players
            WHERE player_id = ${ASCII}
            LIMIT 1`,
          [playerId]
        );
        const player = rows[0];
        if (!player) return null;

        const counts = {};
        const tables = [
          "game_point_ledger",
          "game_operations",
          "game_sessions",
          "game_inventory",
          "game_point_accounts",
          "game_player_identities",
          "game_players",
        ];
        for (const table of tables) {
          const [result] = await conn.query(
            `DELETE FROM ${table} WHERE player_id = ${ASCII}`,
            [playerId]
          );
          counts[table] = Number(result.affectedRows || 0);
        }
        return {
          player_id: player.player_id,
          display_name: player.display_name,
          deleted: counts,
        };
      });
    },

    async getOwnerAdmin() {
      const [rows] = await pool.query(
        `SELECT admin_id, auth_uid, display_name, role, enabled,
                per_grant_limit, daily_grant_limit, created_at
           FROM game_admins
          WHERE role = 'owner' AND enabled = TRUE
          ORDER BY created_at ASC
          LIMIT 1`
      );
      return rows[0] || null;
    },

    async getPlayerByIdentity(issuer, subject, { includeInventory = false } = {}) {
      return lookupIdentity(issuer, subject, pool, includeInventory);
    },

    async bindGuestIdentity({ guestSubject, issuer, subject }) {
      return withTx(async (conn) => {
        // 只锁玩家行。保留游客映射用于校验重试，身份表只需 SELECT、INSERT。
        const [players] = await conn.query(
          `SELECT p.player_id, p.display_name, p.status,
                  (SELECT balance FROM game_point_accounts
                    WHERE player_id = p.player_id) AS balance,
                  ${INVENTORY_COLUMN}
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
        return {
          ...player,
          balance: Number(player.balance),
          inventory: parseJson(player.inventory) || {},
          is_new: false,
        };
      });
    },

    async provisionPlayer({ issuer, subject, displayName }) {
      const providedName = String(displayName || "").trim().slice(0, 24);

      try {
        return await withTx(async (conn) => {
          // 唯一键 (issuer, subject) 负责并发去重；不用 FOR UPDATE，
          // 否则 game_app 需要额外的 UPDATE/LOCK TABLES 权限。
          const existing = await lookupIdentity(issuer, subject, conn);
          if (existing) return existing;

          const playerId = newId();
          const name = newDisplayName({ issuer, playerId, providedName });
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
          // 和身份、积分账户一起提交。缺少物品目录时整次建号回滚。
          const inventory = { ...initialInventory };
          const rows = Object.entries(inventory).map(([id, quantity]) =>
            [playerId, RESOURCE_PREFIX + id, quantity]
          );
          if (rows.length) {
            try {
              await conn.query(
                "INSERT INTO game_inventory (player_id, item_id, quantity) VALUES ?",
                [rows]
              );
            } catch (err) {
              if (err.code === "ER_NO_REFERENCED_ROW_2") {
                throw new AppError(503, "INITIAL_INVENTORY_UNAVAILABLE", "初始资源配置不完整，请稍后重试");
              }
              throw err;
            }
          }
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

    async getAdminByAuthUid(authUid) {
      const [rows] = await pool.query(
        `SELECT admin_id, auth_uid, display_name, role, enabled,
                per_grant_limit, daily_grant_limit, created_at
           FROM game_admins
          WHERE auth_uid = ?
          LIMIT 1`,
        [authUid]
      );
      return rows[0] || null;
    },

    async getDailyGranted(adminId, start, end) {
      const [rows] = await pool.query(
        `SELECT COALESCE(SUM(points_delta), 0) AS total
           FROM game_operations
          WHERE actor_type = 'admin'
            AND actor_id = ${ASCII}
            AND kind = 'admin_grant'
            AND status = 'completed'
            AND created_at >= ?
            AND created_at < ?`,
        [adminId, start, end]
      );
      return Number(rows[0] ? rows[0].total : 0);
    },

    async searchPlayers(query, limit = 20) {
      const q = String(query || "").trim();
      const limitInt = Math.max(1, Math.min(Number(limit) || 20, 100));
      const params = [];
      let sql = `
        SELECT p.player_id, p.display_name, p.status, p.created_at,
               COALESCE(a.balance, 0) AS balance
          FROM game_players p
          LEFT JOIN game_point_accounts a ON a.player_id = p.player_id`;
      if (q) {
        sql += ` WHERE p.player_id = ${ASCII} OR p.display_name LIKE ?`;
        params.push(q, `${q}%`);
      }
      sql += ` ORDER BY p.created_at DESC LIMIT ?`;
      params.push(limitInt);
      const [rows] = await pool.query(sql, params);
      return rows;
    },

    async getPlayerDetail(playerId, dayStart, dayEnd) {
      const [playerRows] = await pool.query(
        `SELECT p.player_id, p.display_name, p.status, p.created_at,
                COALESCE(a.balance, 0) AS balance
           FROM game_players p
           LEFT JOIN game_point_accounts a ON a.player_id = p.player_id
          WHERE p.player_id = ${ASCII}
          LIMIT 1`,
        [playerId]
      );
      if (!playerRows[0]) return null;

      const [ledgerRows] = await pool.query(
        `SELECT ledger_id, delta, balance_before, balance_after, created_at
           FROM game_point_ledger
          WHERE player_id = ${ASCII}
          ORDER BY ledger_id DESC
          LIMIT 20`,
        [playerId]
      );

      const [operationRows] = await pool.query(
        `SELECT operation_id, kind, points_delta, admin_id, reason, status, created_at
           FROM game_operations
          WHERE player_id = ${ASCII}
          ORDER BY created_at DESC, operation_id DESC
          LIMIT 20`,
        [playerId]
      );

      const [dailyRows] = await pool.query(
        `SELECT COALESCE(SUM(points_delta), 0) AS daily_awarded
           FROM game_operations
          WHERE player_id = ${ASCII}
            AND kind = 'game_reward'
            AND status = 'completed'
            AND created_at >= ?
            AND created_at < ?`,
        [playerId, dayStart, dayEnd]
      );

      const player = playerRows[0];
      return {
        player_id: player.player_id,
        display_name: player.display_name,
        status: player.status,
        balance: Number(player.balance),
        created_at: player.created_at,
        daily_awarded: Number(
          dailyRows[0] ? dailyRows[0].daily_awarded : 0
        ),
        recent_ledger: ledgerRows.map((row) => ({
          ledger_id: Number(row.ledger_id),
          delta: Number(row.delta),
          balance_before: Number(row.balance_before),
          balance_after: Number(row.balance_after),
          created_at: row.created_at,
        })),
        recent_operations: operationRows.map((row) => ({
          operation_id: row.operation_id,
          kind: row.kind,
          points_delta: Number(row.points_delta),
          admin_id: row.admin_id,
          reason: row.reason,
          status: row.status,
          created_at: row.created_at,
        })),
      };
    },

    async grantPoints({
      admin,
      playerId,
      points,
      reason,
      requestKey,
      requestHash,
      dayStart,
      dayEnd,
    }) {
      try {
        return await withTx(async (conn) => {
          const [adminRows] = await conn.query(
            `SELECT admin_id, role, enabled, per_grant_limit, daily_grant_limit
               FROM game_admins
              WHERE admin_id = ${ASCII}
              FOR UPDATE`,
            [admin.admin_id]
          );
          const lockedAdmin = adminRows[0];
          if (!lockedAdmin) {
            throw new AppError(403, "FORBIDDEN", "管理员不存在");
          }
          if (!lockedAdmin.enabled) {
            throw new AppError(403, "ADMIN_DISABLED", "管理员已被禁用");
          }
          if (
            lockedAdmin.role !== "owner" &&
            lockedAdmin.role !== "operator"
          ) {
            throw new AppError(403, "FORBIDDEN", "当前角色不能发放积分");
          }

          const [playerRows] = await conn.query(
            `SELECT p.player_id, p.display_name, p.status, a.balance
               FROM game_players p
               JOIN game_point_accounts a ON a.player_id = p.player_id
              WHERE p.player_id = ${ASCII}
              FOR UPDATE`,
            [playerId]
          );
          const player = playerRows[0];
          if (!player) {
            throw new AppError(404, "PLAYER_NOT_FOUND", "玩家不存在");
          }
          if (player.status === "blocked") {
            throw new AppError(403, "PLAYER_BLOCKED", "玩家已被封禁");
          }

          const [dailyRows] = await conn.query(
            `SELECT COALESCE(SUM(points_delta), 0) AS total
               FROM game_operations
              WHERE actor_type = 'admin'
                AND actor_id = ${ASCII}
                AND kind = 'admin_grant'
                AND status = 'completed'
                AND created_at >= ?
                AND created_at < ?`,
            [lockedAdmin.admin_id, dayStart, dayEnd]
          );
          const dailyGranted = Number(dailyRows[0] ? dailyRows[0].total : 0);

          const [existingRows] = await conn.query(
            `SELECT operation_id, request_hash, result_json
               FROM game_operations
              WHERE actor_type = 'admin'
                AND actor_id = ${ASCII}
                AND request_key = ${ASCII}
              LIMIT 1`,
            [lockedAdmin.admin_id, requestKey]
          );
          if (existingRows[0]) {
            if (existingRows[0].request_hash !== requestHash) {
              throw new AppError(
                409,
                "REQUEST_KEY_REUSED",
                "同一个 request_key 使用了不同参数"
              );
            }
            const saved = parseJson(existingRows[0].result_json);
            if (saved) return saved;
            throw new AppError(
              409,
              "REQUEST_KEY_REUSED",
              "该请求已处理，但结果记录不完整"
            );
          }

          const perGrantLimit = Number(lockedAdmin.per_grant_limit);
          const dailyLimit = Number(lockedAdmin.daily_grant_limit);
          if (!Number.isInteger(points) || points <= 0) {
            throw new AppError(
              400,
              "INVALID_REQUEST",
              "积分数量必须是正整数"
            );
          }
          if (points > perGrantLimit) {
            throw new AppError(
              409,
              "ADMIN_LIMIT_EXCEEDED",
              `单次发放不能超过 ${perGrantLimit}`
            );
          }
          if (dailyGranted + points > dailyLimit) {
            throw new AppError(
              409,
              "ADMIN_LIMIT_EXCEEDED",
              `今日发放额度不足，剩余 ${Math.max(
                0,
                dailyLimit - dailyGranted
              )}`
            );
          }

          const trimmedReason = String(reason || "").trim();
          if (!trimmedReason) {
            throw new AppError(400, "INVALID_REASON", "发放原因不能为空");
          }
          if (trimmedReason.length > 500) {
            throw new AppError(
              400,
              "INVALID_REASON",
              "发放原因不能超过 500 字"
            );
          }

          const balanceBefore = Number(player.balance);
          const balanceAfter = balanceBefore + points;
          if (balanceAfter > MAX_UNSIGNED_INT) {
            throw new AppError(
              409,
              "BALANCE_LIMIT",
              "玩家余额超过系统上限"
            );
          }

          const operationId = newId();
          const result = {
            operation_id: operationId,
            player_id: player.player_id,
            points,
            balance_after: balanceAfter,
            admin_daily_granted: dailyGranted + points,
            admin_daily_limit: dailyLimit,
          };

          await conn.query(
            `INSERT INTO game_operations (
               operation_id, actor_type, actor_id, request_key, request_hash,
               player_id, kind, points_delta, admin_id, reason, status, result_json
             ) VALUES (?, 'admin', ?, ?, ?, ?, 'admin_grant', ?, ?, ?, 'completed', ?)`,
            [
              operationId,
              lockedAdmin.admin_id,
              requestKey,
              requestHash,
              player.player_id,
              points,
              lockedAdmin.admin_id,
              trimmedReason,
              JSON.stringify(result),
            ]
          );

          await conn.query(
            `UPDATE game_point_accounts
                SET balance = balance + ?
              WHERE player_id = ${ASCII}`,
            [points, player.player_id]
          );

          await conn.query(
            `INSERT INTO game_point_ledger (
               operation_id, player_id, delta, balance_before, balance_after
             ) VALUES (?, ?, ?, ?, ?)`,
            [
              operationId,
              player.player_id,
              points,
              balanceBefore,
              balanceAfter,
            ]
          );

          return result;
        });
      } catch (err) {
        if (err && err.code === "ER_DUP_ENTRY") {
          const existing = await findOperationByRequestKey(
            admin.admin_id,
            requestKey
          );
          if (existing && existing.request_hash === requestHash) {
            const saved = parseJson(existing.result_json);
            if (saved) return saved;
          }
          throw new AppError(
            409,
            "REQUEST_KEY_REUSED",
            "同一个 request_key 使用了不同参数"
          );
        }
        throw err;
      }
    },

    async listOperations(limit = 50, playerId = "") {
      const limitInt = Math.max(1, Math.min(Number(limit) || 50, 100));
      const [rows] = await pool.query(
        `SELECT o.operation_id, o.kind, o.actor_type, o.actor_id, o.player_id,
                p.display_name AS player_display_name, o.points_delta,
                o.admin_id, o.reason, o.status, o.created_at
           FROM game_operations o
           LEFT JOIN game_players p ON p.player_id = o.player_id
          WHERE o.kind = 'admin_grant'
            AND (? = '' OR o.player_id = ${ASCII})
          ORDER BY o.created_at DESC, o.operation_id DESC
          LIMIT ?`,
        [playerId, playerId, limitInt]
      );
      return rows.map((row) => ({
        operation_id: row.operation_id,
        kind: row.kind,
        actor_type: row.actor_type,
        actor_id: row.actor_id,
        player_id: row.player_id,
        player_display_name: row.player_display_name || "",
        points_delta: Number(row.points_delta),
        admin_id: row.admin_id,
        reason: row.reason,
        status: row.status,
        created_at: row.created_at,
      }));
    },
  };
}

module.exports = { createMysqlRepository };
