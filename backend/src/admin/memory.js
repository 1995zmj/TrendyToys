const { AppError } = require("../lib/errors");
const { requireAdminWrite } = require("../auth");
const { resolveProfile } = require("./players");
const { resolveContacts, contactInUse, maskContacts } = require("./contacts");
const { shanghaiDayRangeUtc } = require("../lib/time");
const { settlePoints, adminOperation, adminLedgerEntry } = require("./service");

function createAdminMemory({ players, identities, operations, ledger, requestKeys, findPlayer, assetLedger }) {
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
  let nextLedgerId = 1;

  function findAdminByUid(authUid) {
    return admins.find((admin) => admin.auth_uid === authUid) || null;
  }

  // 最近操作中可能夹有祈愿，不能按两个列表的下标匹配余额。
  function matchOperations(selected, source) {
    const wanted = new Map(selected.map(row => [row.operation_id, row.player_id]));
    const entries = new Map();
    for (let i = source.length - 1; i >= 0 && entries.size < wanted.size; i--) {
      const row = source[i];
      if (wanted.get(row.operation_id) === row.player_id) entries.set(row.operation_id, row);
    }
    return entries;
  }

  function operationViews(selected, includePlayer = false) {
    const entries = matchOperations(selected, ledger);
    return selected.map(op => ({
      ...adminOperation(op, entries.get(op.operation_id) ?? null),
      ...(includePlayer && {
        actor_type: op.actor_type,
        actor_id: op.actor_id,
        player_id: op.player_id,
        player_display_name: findPlayer(op.player_id)?.display_name || "",
      }),
    }));
  }

  function dailyPointsFor(adminId, start, end) {
    let granted = 0;
    let deducted = 0;
    for (const op of operations) {
      if (op.admin_id !== adminId || op.status !== "completed" ||
          op.created_at < start || op.created_at >= end) continue;
      if (op.kind === "admin_grant") granted += op.points_delta;
      if (op.kind === "admin_deduct") deducted -= op.points_delta;
    }
    return { granted, deducted };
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

  function applyContacts(player, patch) {
    const next = resolveContacts(player, patch);
    for (const other of players) {
      if (other === player) continue;
      if (next.contact_phone && next.contact_phone === other.contact_phone) throw contactInUse("phone");
      if (next.contact_email && next.contact_email === other.contact_email) throw contactInUse("email");
    }
    Object.assign(player, next);
    return maskContacts(next);
  }

  return {
    async updatePlayerProfile(admin, playerId, input) {
      requireAdminWrite(admin);
      const player = findPlayer(playerId);
      const profile = resolveProfile(admin, player, input);
      // 先完成全部校验，避免联系方式冲突时留下部分资料变更。
      if (input.contacts) profile.contacts = applyContacts(player, input.contacts);
      player.display_name = profile.display_name;
      player.status = profile.status;
      return profile;
    },

    async updatePlayerContacts(admin, playerId, patch) {
      requireAdminWrite(admin);
      return applyContacts(findPlayer(playerId), patch);
    },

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
      const assetLedgerBefore = assetLedger.length;
      for (let i = assetLedger.length - 1; i >= 0; i--) {
        if (assetLedger[i].player_id === playerId) assetLedger.splice(i, 1);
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
          game_asset_ledger: assetLedgerBefore - assetLedger.length,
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

    async getAdminByAuthUid(authUid) {
      return findAdminByUid(authUid);
    },

    async getDailyPoints(adminId, start, end) {
      return dailyPointsFor(adminId, start, end);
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

    async getPlayerDetail(playerId, dayStart, dayEnd, includeContacts = false) {
      const player = findPlayer(playerId);
      if (!player) return null;

      const recentLedger = ledger
        .filter((row) => row.player_id === playerId)
        .slice(-20)
        .reverse();
      const ledgerOperations = matchOperations(recentLedger, operations);

      const recentOperations = operations
        .filter((op) => op.player_id === playerId)
        .slice(-20)
        .reverse();

      return {
        player_id: player.player_id,
        display_name: player.display_name,
        status: player.status,
        balance: player.balance,
        created_at: player.created_at,
        daily_awarded: dailyRewardFor(playerId, dayStart, dayEnd),
        ...(includeContacts && { contacts: maskContacts(player) }),
        recent_ledger: recentLedger.map(row => adminLedgerEntry(row, ledgerOperations.get(row.operation_id))),
        recent_operations: operationViews(recentOperations),
      };
    },

    async adjustPoints({ admin, playerId, kind, delta, reason, internalNote = "", requestKey, requestHash, now = new Date() }) {
      requireAdminWrite(admin);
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

      const player = findPlayer(playerId);
      const { start, end } = shanghaiDayRangeUtc(now);
      const daily = dailyPointsFor(admin.admin_id, start, end);
      const result = settlePoints(admin, player, delta, daily);
      const operationId = result.operation_id;
      const operation = {
        operation_id: operationId,
        actor_type: "admin",
        actor_id: admin.admin_id,
        request_key: requestKey,
        request_hash: requestHash,
        player_id: player.player_id,
        kind,
        points_delta: delta,
        admin_id: admin.admin_id,
        reason,
        internal_note: internalNote,
        status: "completed",
        created_at: now,
      };
      operations.push(operation);

      ledger.push({
        ledger_id: nextLedgerId++,
        operation_id: operationId,
        player_id: player.player_id,
        delta,
        balance_before: player.balance,
        balance_after: result.balance_after,
        created_at: now,
      });

      player.balance = result.balance_after;
      requestKeys.set(key, { hash: requestHash, result });
      return result;
    },

    async listOperations(limit = 50, playerId = "") {
      const selected = operations
        .filter((op) => op.kind === "admin_grant" || op.kind === "admin_deduct")
        .filter((op) => (playerId ? op.player_id === playerId : true))
        .slice(-limit)
        .reverse();
      return operationViews(selected, true);
    },
  };
}

module.exports = { createAdminMemory };
