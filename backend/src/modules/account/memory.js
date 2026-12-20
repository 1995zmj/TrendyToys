const { newId } = require("../../lib/ids");
const { newDisplayName } = require("../../lib/displayName");
const { requirePlayer } = require("../../core/player");
const {
  GUEST_ISSUER, guestAlreadyBound, platformAlreadyBound, requireActiveGuest, needsBinding,
} = require("./binding");
const { grantInitial } = require("../inventory/memory");

function createAccountMemory(state, initialInventory) {
  const { players, findPlayer, identities } = state;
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
    currentPlayer({ issuer, subject, playerId }) {
      return requirePlayer(lookupIdentity(issuer, subject), playerId);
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
      const existing = lookupIdentity(issuer, subject);
      if (existing) return playerSummary(existing, false);

      const playerId = newId();
      const name = newDisplayName({ issuer, playerId, providedName: displayName });
      const player = {
        player_id: playerId,
        display_name: name,
        status: "active",
        created_at: new Date(),
        balance: 0,
        inventory: grantInitial(state, playerId, initialInventory),
      };
      players.push(player);
      identities.set(key, playerId);
      return playerSummary(player, true);
    },
  };
}

module.exports = { createAccountMemory };
