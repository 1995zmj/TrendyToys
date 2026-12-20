const { getBearerToken } = require("../auth");
const { verifyGameToken } = require("../lib/jwt");
const { unauthenticated, forbidden } = require("../lib/errors");
const { GUEST_ISSUER } = require("../modules/account/binding");

function playerIdentity(req, cfg) {
  let token;
  try {
    token = verifyGameToken(getBearerToken(req), cfg.jwtSecret);
  } catch {
    throw unauthenticated("登录态无效或已过期");
  }
  const { idp, sub, player_id, platform } = token;
  const supported = platform === "guest" ? idp === GUEST_ISSUER :
    (platform === "wechat" || platform === "douyin") && idp === platform + ":" + (cfg[platform]?.appId || "mock");
  if (!supported || token.typ !== "player" || typeof player_id !== "string" || !player_id ||
      typeof sub !== "string" || !sub) {
    throw unauthenticated("请用玩家账号登录");
  }
  return { issuer: idp, subject: sub, playerId: player_id };
}

function requirePlayer(player, playerId) {
  if (!player || player.player_id !== playerId) throw unauthenticated("玩家身份已变更，请重新登录");
  if (player.status !== "active") throw forbidden("PLAYER_BLOCKED", "该账号已被限制登录");
  return player;
}

module.exports = { playerIdentity, requirePlayer };
