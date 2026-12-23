const { AppError } = require("../lib/errors");
const { requireAdminWrite } = require("../auth");
const { resolveProfile } = require("./players");
const { resolveContacts, contactInUse, maskContacts } = require("./contacts");
const { shanghaiDayRangeUtc } = require("../lib/time");
const { settlePoints, adminOperation, adminLedgerEntry } = require("./service");

async function dailyPointsFor(db, adminId, start, end) {
  const { rows } = await db.query(
    `SELECT COALESCE(SUM(CASE WHEN kind = 'admin_grant' THEN points_delta ELSE 0 END), 0) AS granted,
            COALESCE(SUM(CASE WHEN kind = 'admin_deduct' THEN -points_delta ELSE 0 END), 0) AS deducted
       FROM game_operations
      WHERE admin_id = $1
        AND status = 'completed'
        AND created_at >= $2
        AND created_at < $3`,
    [adminId, start, end]
  );
  return { granted: Number(rows[0].granted), deducted: Number(rows[0].deducted) };
}

function adminRow(row) {
  if (!row) return null;
  return {
    ...row,
    per_grant_limit: Number(row.per_grant_limit),
    daily_grant_limit: Number(row.daily_grant_limit),
  };
}

async function lockAdmin(conn, adminId) {
  const { rows } = await conn.query(
    `SELECT admin_id, role, enabled, per_grant_limit, daily_grant_limit
       FROM game_admins
      WHERE admin_id = $1
      FOR UPDATE`,
    [adminId]
  );
  requireAdminWrite(rows[0]);
  return adminRow(rows[0]);
}

function contactRow(row) {
  return row && { ...row, contact_version: Number(row.contact_version ?? 0) };
}

// 编辑资料时用一条 UPDATE 同时保存昵称、状态和绑定。旧版只提交联系方式。
async function saveContacts(conn, playerId, player, patch, profile) {
  const next = resolveContacts(contactRow(player), patch);
  if (!profile && next.contact_version === patch.expected_version) return maskContacts(next);
  const args = [next.contact_phone, next.contact_email, next.contact_version];
  if (profile) args.push(profile.display_name, profile.status);
  try {
    await conn.query(
      `UPDATE game_players SET contact_phone = $1, contact_email = $2, contact_version = $3
         ${profile ? ", display_name = $4, status = $5" : ""}
        WHERE player_id = ${profile ? "$6" : "$4"}`,
      [...args, playerId]
    );
  } catch (error) {
    // 唯一键冲突消息包含明文联系方式，不能透传或写入请求日志。
    if (error.code === "23505") {
      const key = /^uq_player_contact_(phone|email)$/.exec(error.constraint);
      if (key) throw contactInUse(key[1]);
    }
    throw new AppError(500, "CONTACTS_UPDATE_FAILED", "联系方式保存失败，请稍后重试");
  }
  return maskContacts(next);
}

function createAdminPostgres({ pool, withTx, withGmTx }) {
  async function findOperationByRequestKey(db, adminId, requestKey) {
    const { rows } = await db.query(
      `SELECT operation_id, request_hash, result_json
         FROM game_operations
        WHERE actor_type = 'admin'
          AND actor_id = $1
          AND request_key = $2
        LIMIT 1`,
      [adminId, requestKey]
    );
    return rows[0] || null;
  }

  return {
    async updatePlayerProfile(admin, playerId, input) {
      return withTx(async (conn) => {
        const lockedAdmin = await lockAdmin(conn, admin.admin_id);
        const { rows } = await conn.query(
          `SELECT player_id, display_name, status
                  ${input.contacts ? ", contact_phone, contact_email, contact_version" : ""}
             FROM game_players
            WHERE player_id = $1 FOR UPDATE`,
          [playerId]
        );
        const profile = resolveProfile(lockedAdmin, rows[0], input);
        if (input.contacts) {
          profile.contacts = await saveContacts(conn, playerId, rows[0], input.contacts, profile);
          return profile;
        }
        await conn.query(
          `UPDATE game_players SET display_name = $1, status = $2 WHERE player_id = $3`,
          [profile.display_name, profile.status, playerId]
        );
        return profile;
      });
    },

    async updatePlayerContacts(admin, playerId, patch) {
      return withTx(async (conn) => {
        await lockAdmin(conn, admin.admin_id);
        const { rows } = await conn.query(
          `SELECT contact_phone, contact_email, contact_version FROM game_players
            WHERE player_id = $1 FOR UPDATE`,
          [playerId]
        );
        return saveContacts(conn, playerId, rows[0], patch);
      });
    },

    async deletePlayer(playerId) {
      return withGmTx(async (conn) => {
        const { rows } = await conn.query(
          `SELECT player_id, display_name
             FROM game_players
            WHERE player_id = $1
            LIMIT 1 FOR UPDATE`,
          [playerId]
        );
        const player = rows[0];
        if (!player) return null;

        const counts = {};
        const tables = [
          "game_point_ledger",
          "game_asset_ledger",
          "game_operations",
          "game_sessions",
          "game_inventory",
          "game_point_accounts",
          "game_player_identities",
          "game_players",
        ];
        for (const table of tables) {
          const { rowCount } = await conn.query(
            `DELETE FROM ${table} WHERE player_id = $1`,
            [playerId]
          );
          counts[table] = rowCount;
        }
        return {
          player_id: player.player_id,
          display_name: player.display_name,
          deleted: counts,
        };
      });
    },

    async getOwnerAdmin() {
      const { rows } = await pool.query(
        `SELECT admin_id, auth_uid, display_name, role, enabled,
                per_grant_limit, daily_grant_limit, created_at
           FROM game_admins
          WHERE role = 'owner' AND enabled = TRUE
          ORDER BY created_at ASC
          LIMIT 1`
      );
      return adminRow(rows[0]);
    },

    async getAdminByAuthUid(authUid) {
      const { rows } = await pool.query(
        `SELECT admin_id, auth_uid, display_name, role, enabled,
                per_grant_limit, daily_grant_limit, created_at
           FROM game_admins
          WHERE auth_uid = $1
          LIMIT 1`,
        [authUid]
      );
      return adminRow(rows[0]);
    },

    async getDailyPoints(adminId, start, end) {
      return dailyPointsFor(pool, adminId, start, end);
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
        sql += ` WHERE p.player_id = $1 OR p.display_name ILIKE $2`;
        params.push(q, `${q}%`);
      }
      sql += " ORDER BY p.created_at DESC LIMIT $" + (params.length + 1);
      params.push(limitInt);
      const { rows } = await pool.query(sql, params);
      return rows.map(row => ({ ...row, balance: Number(row.balance) }));
    },

    async getPlayerDetail(playerId, dayStart, dayEnd, includeContacts = false) {
      const { rows: playerRows } = await pool.query(
        `SELECT p.player_id, p.display_name, p.status, p.created_at,
                ${includeContacts ? "p.contact_phone, p.contact_email, p.contact_version," : ""}
                COALESCE(a.balance, 0) AS balance
           FROM game_players p
           LEFT JOIN game_point_accounts a ON a.player_id = p.player_id
          WHERE p.player_id = $1
          LIMIT 1`,
        [playerId]
      );
      if (!playerRows[0]) return null;

      const { rows: ledgerRows } = await pool.query(
        `SELECT l.ledger_id, l.operation_id, l.delta, l.balance_before, l.balance_after, l.created_at,
                o.kind, o.points_delta, o.admin_id, o.reason, o.internal_note, o.status
           FROM game_point_ledger l
           LEFT JOIN game_operations o ON o.operation_id = l.operation_id AND o.player_id = l.player_id
          WHERE l.player_id = $1
          ORDER BY l.ledger_id DESC
          LIMIT 20`,
        [playerId]
      );

      const { rows: operationRows } = await pool.query(
        `SELECT o.operation_id, o.kind, o.points_delta, o.admin_id, o.reason, o.internal_note,
                o.status, o.created_at, l.balance_before, l.balance_after
           FROM game_operations o
           LEFT JOIN game_point_ledger l ON l.operation_id = o.operation_id AND l.player_id = o.player_id
          WHERE o.player_id = $1
          ORDER BY o.created_at DESC, o.operation_id DESC
          LIMIT 20`,
        [playerId]
      );

      const { rows: dailyRows } = await pool.query(
        `SELECT COALESCE(SUM(points_delta), 0) AS daily_awarded
           FROM game_operations
          WHERE player_id = $1
            AND kind = 'game_reward'
            AND status = 'completed'
            AND created_at >= $2
            AND created_at < $3`,
        [playerId, dayStart, dayEnd]
      );

      const player = playerRows[0];
      return {
        player_id: player.player_id,
        display_name: player.display_name,
        status: player.status,
        balance: Number(player.balance),
        created_at: player.created_at,
        ...(includeContacts && { contacts: maskContacts(contactRow(player)) }),
        daily_awarded: Number(
          dailyRows[0] ? dailyRows[0].daily_awarded : 0
        ),
        recent_ledger: ledgerRows.map(row => {
          // 后台旧接口用数字表示安全整数，更大的流水号保留十进制字符串。
          const id = Number(row.ledger_id);
          const entry = Number.isSafeInteger(id) ? { ...row, ledger_id: id } : row;
          return adminLedgerEntry(entry, row);
        }),
        recent_operations: operationRows.map(row => adminOperation(row)),
      };
    },

    async adjustPoints({ admin, playerId, kind, delta, reason, internalNote = "", requestKey, requestHash }) {
      try {
        return await withTx(async (conn) => {
          const lockedAdmin = await lockAdmin(conn, admin.admin_id);

          const existing = await findOperationByRequestKey(conn, lockedAdmin.admin_id, requestKey);
          if (existing) {
            if (existing.request_hash !== requestHash) {
              throw new AppError(409, "REQUEST_KEY_REUSED", "同一个 request_key 使用了不同参数");
            }
            const saved = existing.result_json;
            if (saved) return saved;
            throw new AppError(409, "REQUEST_KEY_REUSED", "该请求已处理，但结果记录不完整");
          }

          const { rows: playerRows } = await conn.query(
            `SELECT p.player_id, p.display_name, p.status, a.balance
               FROM game_players p
               JOIN game_point_accounts a ON a.player_id = p.player_id
              WHERE p.player_id = $1
              FOR UPDATE`,
            [playerId]
          );
          const player = playerRows[0];
          const now = new Date();
          const { start, end } = shanghaiDayRangeUtc(now);
          const daily = await dailyPointsFor(conn, lockedAdmin.admin_id, start, end);
          const result = settlePoints(lockedAdmin, player, delta, daily);

          await conn.query(
            `INSERT INTO game_operations (
               operation_id, actor_type, actor_id, request_key, request_hash,
               player_id, kind, points_delta, admin_id, reason, internal_note, status, result_json, created_at
             ) VALUES ($1, 'admin', $2, $3, $4, $5, $6, $7, $8, $9, $10, 'completed', $11, $12)`,
            [
              result.operation_id,
              lockedAdmin.admin_id,
              requestKey,
              requestHash,
              player.player_id,
              kind,
              delta,
              lockedAdmin.admin_id,
              reason,
              internalNote,
              JSON.stringify(result),
              now,
            ]
          );

          await conn.query(
            `UPDATE game_point_accounts
                SET balance = $1
              WHERE player_id = $2`,
            [result.balance_after, player.player_id]
          );

          await conn.query(
            `INSERT INTO game_point_ledger (
               operation_id, player_id, delta, balance_before, balance_after, created_at
             ) VALUES ($1, $2, $3, $4, $5, $6)`,
            [result.operation_id, player.player_id, delta, player.balance, result.balance_after, now]
          );

          return result;
        });
      } catch (err) {
        if (err && err.code === "23505") {
          const existing = await findOperationByRequestKey(
            pool,
            admin.admin_id,
            requestKey
          );
          if (existing && existing.request_hash === requestHash) {
            const saved = existing.result_json;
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
      const { rows } = await pool.query(
        `SELECT o.operation_id, o.kind, o.actor_type, o.actor_id, o.player_id,
                p.display_name AS player_display_name, o.points_delta,
                o.admin_id, o.reason, o.internal_note, o.status, o.created_at,
                l.balance_before, l.balance_after
           FROM game_operations o
           LEFT JOIN game_players p ON p.player_id = o.player_id
           LEFT JOIN game_point_ledger l ON l.operation_id = o.operation_id AND l.player_id = o.player_id
          WHERE o.kind IN ('admin_grant', 'admin_deduct')
            AND ($1::text = '' OR o.player_id = $1)
          ORDER BY o.created_at DESC, o.operation_id DESC
          LIMIT $2`,
        [playerId, limitInt]
      );
      return rows.map((row) => ({
        ...adminOperation(row),
        actor_type: row.actor_type,
        actor_id: row.actor_id,
        player_id: row.player_id,
        player_display_name: row.player_display_name || "",
      }));
    },
  };
}

module.exports = { createAdminPostgres };
