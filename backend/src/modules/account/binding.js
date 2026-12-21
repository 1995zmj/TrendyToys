const { createHash } = require("node:crypto");
const { AppError, conflict } = require("../../lib/errors");

const GUEST_ISSUER = "guest:device";

function guestSubject(guestKey) {
  return createHash("sha256").update(guestKey).digest("hex");
}

function guestAlreadyBound(status) {
  return new AppError(status, "GUEST_ALREADY_BOUND", "该游客账号已绑定，请使用已绑定的平台账号登录");
}

function platformAlreadyBound() {
  return conflict("PLATFORM_ALREADY_BOUND", "该平台账号已有游戏角色，无法绑定当前游客账号");
}

function requireActiveGuest(player) {
  if (!player) {
    throw new AppError(401, "GUEST_CREDENTIAL_INVALID", "游客账号不存在或凭证已失效");
  }
  if (player.status === "blocked") {
    throw new AppError(403, "PLAYER_BLOCKED", "该账号已被限制登录");
  }
}

// 仅允许首次绑定，或重新验证了同一平台身份后的幂等重试。
function needsBinding(existing, issuer, subject) {
  if (!issuer || issuer === GUEST_ISSUER || !subject) {
    throw new AppError(400, "INVALID_REQUEST", "平台身份无效");
  }
  if (!existing) return true;
  if (existing.issuer !== issuer || existing.subject !== subject) {
    throw guestAlreadyBound(409);
  }
  return false;
}

module.exports = {
  GUEST_ISSUER,
  guestSubject,
  guestAlreadyBound,
  platformAlreadyBound,
  requireActiveGuest,
  needsBinding,
};
