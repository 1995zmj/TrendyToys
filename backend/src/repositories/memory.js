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
  const admins = [
    {
      admin_id: "aaaaaaaa-aaaa-4aaa-8aaa-aaaaaaaaaaaa",
      auth_uid: "dev-admin",
      display_name: "开发管理员",
      role: "owner",
      enabled: true,
      per_grant_limit: 10000,
      daily_grant_limit: 100000,
      created_at: new Date(),
    },
    {
      admin_id: "bbbbbbbb-bbbb-4bbb-8bbb-bbbbbbbbbbbb",
      auth_uid: "dev-viewer",
      display_name: "只读管理员",
      role: "viewer",
      enabled: true,
      per_grant_limit: 0,
      daily_grant_limit: 0,
      created_at: new Date(),
    },
  ];

  const operations = [];
  const ledger = [];
  const requestKeys = new Map();
  const identities = new Map();
  let nextLedgerId = 1;

  function findPlayer(playerId) {
    return players.find((player) => player.player_id === playerId) || null;
  }

  function findBinding(playerId) {
    for (const [key, owner] of identities) {
      if (owner !== playerId) continue;
      const [issuer, subject] = JSON.parse(key);
      if (issuer !== GUEST_ISSUER) return { issuer, subject };
    }
    return null;
  }

  function lookupIdentity(issuer, subject) {
    const playerId = identities.get(JSON.stringify([issuer, subject]));
    if (!playerId) return null;
    if (issuer === GUEST_ISSUER && findBinding(playerId)) {
      throw guestAlreadyBound(401);
    }
    return findPlayer(playerId);
  }

  function findAdminByUid(authUid) {
    return admins.find((admin) => admin.auth_uid === authUid) || null;
  }

  function dailyGrantedFor(adminId, start, end) {
    return operations
      .filter(
        (op) =>
          op.kind === "admin_grant" &&
          op.status === "completed" &&
          op.actor_id === adminId &&
          op.created_at >= start &&
          op.created_at < end
      )
      .reduce((sum, op) => sum + Number(op.points_delta), 0);
  }

  function dailyRewardFor(playerId, start, end) {
    return operations
      .filter(
        (op) =>
          op.kind === "game_reward" &&
          op.status === "completed" &&
          op.player_id === playerId &&
          op.created_at >= start &&
          op.created_at < end
      )
      .reduce((sum, op) => sum + Number(op.points_delta), 0);
  }

  function playerSummary(player, isNew, includeInventory = true) {
    return {
      player_id: player.player_id,
      display_name: player.display_name,
      status: player.status,
      balance: player.balance,
      ...(includeInventory && { inventory: { ...player.inventory } }),
      is_new: isNew,
    };
  }

  return {
    async ping() {
      return true;
    },

    async close() {},

    async deletePlayer(playerId) {
      const index = players.findIndex((player) => player.player_id === playerId);
      if (index < 0) return null;
      const player = players[index];

      const operationsBefore = operations.length;
      for (let i = operations.length - 1; i >= 0; i--) {
        if (operations[i].player_id === playerId) operations.splice(i, 1);
      }
      const ledgerBefore = ledger.length;
      for (let i = ledger.length - 1; i >= 0; i--) {
        if (ledger[i].player_id === playerId) ledger.splice(i, 1);
      }
      let identitiesDeleted = 0;
      for (const [key, value] of [...identities.entries()]) {
        if (value === playerId) {
          identities.delete(key);
          identitiesDeleted += 1;
        }
      }
      for (const [key, value] of [...requestKeys.entries()]) {
        if (value && value.result && value.result.player_id === playerId) {
          requestKeys.delete(key);
        }
      }
      players.splice(index, 1);

      return {
        player_id: player.player_id,
        display_name: player.display_name,
        deleted: {
          game_point_ledger: ledgerBefore - ledger.length,
          game_operations: operationsBefore - operations.length,
          game_sessions: 0,
          game_inventory: Object.keys(player.inventory || {}).length,
          game_point_accounts: 1,
          game_player_identities: identitiesDeleted,
          game_players: 1,
        },
      };
    },

    async getOwnerAdmin() {
      return admins.find((admin) => admin.role === "owner" && admin.enabled) || null;
    },

    async getPlayerByIdentity(issuer, subject, { includeInventory = false } = {}) {
      const player = lookupIdentity(issuer, subject);
      return player ? playerSummary(player, false, includeInventory) : null;
    },

    async bindGuestIdentity({ guestSubject, issuer, subject }) {
      const playerId = identities.get(JSON.stringify([GUEST_ISSUER, guestSubject]));
      const player = findPlayer(playerId);
      requireActiveGuest(player);
      if (needsBinding(findBinding(playerId), issuer, subject)) {
        const key = JSON.stringify([issuer, subject]);
        if (identities.has(key)) throw platformAlreadyBound();
        identities.set(key, playerId);
      }
      return playerSummary(player, false);
    },

    async provisionPlayer({ issuer, subject, displayName }) {
      const key = JSON.stringify([issuer, subject]);
      const providedName = String(displayName || "").trim().slice(0, 24);
      const existing = lookupIdentity(issuer, subject);
      if (existing) return playerSummary(existing, false);

      const playerId = newId();
      const name = newDisplayName({ issuer, playerId, providedName });
      const player = {
        player_id: playerId,
        display_name: name,
        status: "active",
        created_at: new Date(),
        balance: 0,
        inventory: { ...initialInventory },
      };
      players.push(player);
      identities.set(key, playerId);
      return playerSummary(player, true);
    },

    async getAdminByAuthUid(authUid) {
      return findAdminByUid(authUid);
    },

    async getDailyGranted(adminId, start, end) {
      return dailyGrantedFor(adminId, start, end);
    },

    async searchPlayers(query, limit = 20) {
      const q = String(query || "").trim().toLowerCase();
      return players
        .filter((player) => {
          if (!q) return true;
          return (
            player.player_id.toLowerCase().includes(q) ||
            player.display_name.toLowerCase().includes(q)
          );
        })
        .slice(0, limit)
        .map((player) => ({
          player_id: player.player_id,
          display_name: player.display_name,
          status: player.status,
          balance: player.balance,
          created_at: player.created_at,
        }));
    },

    async getPlayerDetail(playerId, dayStart, dayEnd) {
      const player = findPlayer(playerId);
      if (!player) return null;

      const recentLedger = ledger
        .filter((row) => row.player_id === playerId)
        .slice(-20)
        .reverse()
        .map((row) => ({
          ledger_id: row.ledger_id,
          delta: row.delta,
          balance_before: row.balance_before,
          balance_after: row.balance_after,
          created_at: row.created_at,
        }));

      const recentOperations = operations
        .filter((op) => op.player_id === playerId)
        .slice(-20)
        .reverse()
        .map((op) => ({
          operation_id: op.operation_id,
          kind: op.kind,
          points_delta: op.points_delta,
          admin_id: op.admin_id || null,
          reason: op.reason || "",
          status: op.status,
          created_at: op.created_at,
        }));

      return {
        player_id: player.player_id,
        display_name: player.display_name,
        status: player.status,
        balance: player.balance,
        created_at: player.created_at,
        daily_awarded: dailyRewardFor(playerId, dayStart, dayEnd),
        recent_ledger: recentLedger,
        recent_operations: recentOperations,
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
      now = new Date(),
    }) {
      const key = `${admin.admin_id}:${requestKey}`;
      const existing = requestKeys.get(key);
      if (existing) {
        if (existing.hash !== requestHash) {
          throw new AppError(
            409,
            "REQUEST_KEY_REUSED",
            "同一个 request_key 使用了不同参数"
          );
        }
        return existing.result;
      }

      if (!admin.enabled) {
        throw new AppError(403, "ADMIN_DISABLED", "管理员已被禁用");
      }
      if (admin.role !== "owner" && admin.role !== "operator") {
        throw new AppError(403, "FORBIDDEN", "当前角色不能发放积分");
      }

      const player = findPlayer(playerId);
      if (!player) {
        throw new AppError(404, "PLAYER_NOT_FOUND", "玩家不存在");
      }
      if (player.status === "blocked") {
        throw new AppError(403, "PLAYER_BLOCKED", "玩家已被封禁");
      }

      if (!Number.isInteger(points) || points <= 0) {
        throw new AppError(400, "INVALID_REQUEST", "积分数量必须是正整数");
      }
      if (points > admin.per_grant_limit) {
        throw new AppError(
          409,
          "ADMIN_LIMIT_EXCEEDED",
          `单次发放不能超过 ${admin.per_grant_limit}`
        );
      }

      const dailyGranted = dailyGrantedFor(admin.admin_id, dayStart, dayEnd);
      if (dailyGranted + points > admin.daily_grant_limit) {
        throw new AppError(
          409,
          "ADMIN_LIMIT_EXCEEDED",
          `今日发放额度不足，剩余 ${Math.max(
            0,
            admin.daily_grant_limit - dailyGranted
          )}`
        );
      }

      const trimmedReason = String(reason || "").trim();
      if (!trimmedReason) {
        throw new AppError(400, "INVALID_REASON", "发放原因不能为空");
      }
      if (trimmedReason.length > 500) {
        throw new AppError(400, "INVALID_REASON", "发放原因不能超过 500 字");
      }

      if (player.balance + points > MAX_UNSIGNED_INT) {
        throw new AppError(409, "BALANCE_LIMIT", "玩家余额超过系统上限");
      }

      const balanceBefore = player.balance;
      const balanceAfter = balanceBefore + points;
      player.balance = balanceAfter;

      const operationId = newId();
      const operation = {
        operation_id: operationId,
        actor_type: "admin",
        actor_id: admin.admin_id,
        request_key: requestKey,
        request_hash: requestHash,
        player_id: player.player_id,
        kind: "admin_grant",
        points_delta: points,
        admin_id: admin.admin_id,
        reason: trimmedReason,
        status: "completed",
        created_at: now,
      };
      operations.push(operation);

      ledger.push({
        ledger_id: nextLedgerId++,
        operation_id: operationId,
        player_id: player.player_id,
        delta: points,
        balance_before: balanceBefore,
        balance_after: balanceAfter,
        created_at: now,
      });

      const result = {
        operation_id: operationId,
        player_id: player.player_id,
        points,
        balance_after: balanceAfter,
        admin_daily_granted: dailyGranted + points,
        admin_daily_limit: admin.daily_grant_limit,
      };

      requestKeys.set(key, { hash: requestHash, result });
      return result;
    },

    async listOperations(limit = 50, playerId = "") {
      return operations
        .filter((op) => op.kind === "admin_grant")
        .filter((op) => (playerId ? op.player_id === playerId : true))
        .slice(-limit)
        .reverse()
        .map((op) => {
          const player = findPlayer(op.player_id);
          return {
            operation_id: op.operation_id,
            kind: op.kind,
            actor_type: op.actor_type,
            actor_id: op.actor_id,
            player_id: op.player_id,
            player_display_name: player ? player.display_name : "",
            points_delta: op.points_delta,
            admin_id: op.admin_id || null,
            reason: op.reason || "",
            status: op.status,
            created_at: op.created_at,
          };
        });
    },
  };
}

module.exports = { createMemoryRepository };
