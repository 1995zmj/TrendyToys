const { randomBytes, createHash } = require("node:crypto");
const { AppError, badRequest, unauthenticated, forbidden } = require("../lib/errors");
const { signGameToken, verifyGameToken } = require("../lib/jwt");
const { getBearerToken } = require("../auth");
const { GUEST_ISSUER } = require("../repositories/guestBinding");
const { readJson } = require("../http");
const { log } = require("../lib/logger");
const { code2session: wechatCode2Session } = require("../services/wechat");
const { code2session: douyinCode2Session } = require("../services/douyin");

const CODE_PATTERN = /^[A-Za-z0-9_-]{8,128}$/;
const DOUYIN_CODE_PATTERN = /^[A-Za-z0-9_-]{1,256}$/;

function sanitizeNickname(value) {
  const text = String(value || "")
    .replace(/[\u0000-\u001f\u007f]/g, "")
    .trim()
    .slice(0, 24);
  if (!text) return "";
  // 微信在未授权/隐私调整后可能返回占位昵称，不能写入玩家名。
  if (["微信用户", "微信昵称", "WeChat User"].includes(text)) {
    return "";
  }
  return text;
}

function sendSession({ issuer, subject, platform, player, send, cfg, guestKey }) {
  if (!player) {
    throw new AppError(500, "PLAYER_PROVISION_FAILED", "玩家创建失败");
  }
  log("info", `${platform}_login_player`, {
    player_id: player.player_id,
    is_new: !!player.is_new,
  });
  if (player.status === "blocked") {
    throw new AppError(403, "PLAYER_BLOCKED", "该账号已被限制登录");
  }

  const { token, expiresAt } = signGameToken({
    idp: issuer,
    sub: subject,
    playerId: player.player_id,
    platform,
    secret: cfg.jwtSecret,
    ttlSeconds: cfg.tokenTtlSeconds,
  });

  send(200, {
    ok: true,
    data: {
      ...(guestKey ? { guest_key: guestKey } : {}),
      game_token: token,
      expires_at: expiresAt,
      platform,
      player: {
        player_id: player.player_id,
        display_name: player.display_name,
        status: player.status,
        is_new: !!player.is_new,
        inventory: player.inventory,
      },
    },
  });
}

/** 首次由服务端生成游客凭证；数据库仅保存摘要，后续凭证用于复用账号。 */
async function handleGuestLogin({ req, repo, send, cfg }) {
  const body = await readJson(req);
  const supplied = Object.prototype.hasOwnProperty.call(body, "guest_key");
  if (supplied && (typeof body.guest_key !== "string" || !/^[0-9a-f]{64}$/.test(body.guest_key))) {
    throw badRequest("INVALID_REQUEST", "游客凭证格式不正确");
  }
  const guestKey = supplied ? body.guest_key : randomBytes(32).toString("hex");
  const subject = createHash("sha256").update(guestKey).digest("hex");
  // 旧凭证只能查找，不能在失效、升级或删号后重新创建玩家。
  const issuer = GUEST_ISSUER;
  const player = supplied
    ? await repo.getPlayerByIdentity(issuer, subject, { includeInventory: true })
    : await repo.provisionPlayer({ issuer, subject });
  if (supplied && !player) {
    throw new AppError(401, "GUEST_CREDENTIAL_INVALID", "游客账号不存在或凭证已失效");
  }
  sendSession({ issuer, subject, platform: "guest", player, send, cfg, guestKey });
}

async function resolveWechat(body, cfg) {
  const code = typeof body.code === "string" ? body.code.trim() : "";
  if (!CODE_PATTERN.test(code)) {
    throw badRequest("INVALID_REQUEST", "code 格式不正确");
  }

  const wechat = cfg.wechat || {};
  if (!wechat.mock && (!wechat.appId || !wechat.appSecret)) {
    throw new AppError(503, "WECHAT_LOGIN_UNAVAILABLE", "微信登录暂未开通");
  }

  const { openid } = await wechatCode2Session({
    appId: wechat.appId,
    appSecret: wechat.appSecret,
    code,
    mock: !!wechat.mock,
  });

  return { issuer: `wechat:${wechat.appId || "mock"}`, subject: openid };
}

async function resolveDouyin(body, cfg, binding) {
  const code = typeof body.code === "string" ? body.code.trim() : "";
  const anonymousCode = String(body.anonymous_code || body.anonymousCode || "").trim();

  if (!code && !anonymousCode) {
    throw badRequest("INVALID_REQUEST", "缺少抖音登录凭证");
  }
  if (code && !DOUYIN_CODE_PATTERN.test(code)) {
    throw badRequest("INVALID_REQUEST", "code 格式不正确");
  }
  if (anonymousCode && !DOUYIN_CODE_PATTERN.test(anonymousCode)) {
    throw badRequest("INVALID_REQUEST", "anonymous_code 格式不正确");
  }

  const douyin = cfg.douyin || {};
  if (!douyin.mock && (!douyin.appId || !douyin.appSecret)) {
    throw new AppError(503, "DOUYIN_LOGIN_UNAVAILABLE", "抖音登录暂未开通");
  }

  const { openid, anonymousOpenid } = await douyinCode2Session({
    appId: douyin.appId,
    appSecret: douyin.appSecret,
    code,
    anonymousCode,
    mock: !!douyin.mock,
  });
  // 匿名身份仅兼容旧版登录，不能作为找回游客账号的依据。
  const subject = openid || (!binding && anonymousOpenid);
  if (!subject) {
    throw new AppError(401, "DOUYIN_LOGIN_FAILED", "抖音登录失败");
  }

  return { issuer: `douyin:${douyin.appId || "mock"}`, subject };
}

function requireGuestSubject(req, cfg) {
  let payload;
  try {
    payload = verifyGameToken(getBearerToken(req), cfg.jwtSecret);
  } catch {
    throw unauthenticated("请重新登录游客账号后再绑定");
  }
  if (payload.typ !== "player" || payload.idp !== GUEST_ISSUER ||
      payload.platform !== "guest" || typeof payload.sub !== "string" ||
      !/^[0-9a-f]{64}$/.test(payload.sub)) {
    throw forbidden("GUEST_REQUIRED", "仅游客账号可以绑定平台");
  }
  return payload.sub;
}

async function handlePlatform({ req, repo, send, cfg }, platform, binding) {
  const guestSubject = binding ? requireGuestSubject(req, cfg) : null;
  const body = await readJson(req);
  if (binding && (typeof body.code !== "string" || !body.code.trim() ||
      Object.keys(body).some(key => key !== "code"))) {
    throw badRequest("INVALID_REQUEST", "绑定仅接受已登录的平台授权码");
  }
  const identity = platform === "wechat"
    ? await resolveWechat(body, cfg)
    : await resolveDouyin(body, cfg, binding);
  // 两条路径共享平台验真，绑定绝不能先走普通登录自动建号。
  const player = binding
    ? await repo.bindGuestIdentity({ guestSubject, ...identity })
    : await repo.provisionPlayer({ ...identity, displayName: sanitizeNickname(body.nickname) });
  if (binding) {
    log("info", "guest_bound", { player_id: player.player_id, platform });
  }
  sendSession({ ...identity, platform, player, send, cfg });
}

/**
 * 玩家侧登录。支持游客、微信小游戏和抖音小游戏：
 *   POST /v1/auth/guest   { guest_key? }
 *   POST /v1/auth/wechat  { code, nickname? }
 *   POST /v1/auth/douyin  { code?, anonymous_code?, nickname? }
 *   POST /v1/auth/bind/{wechat|douyin}  Bearer 游客令牌 + { code }
 * 返回 game_token 和玩家基础信息；不返回 openid / session_key。
 */
async function handlePlayerAuthRoutes(context) {
  const { req, url } = context;
  if (req.method !== "POST") {
    return false;
  }
  if (url.pathname === "/v1/auth/guest") {
    await handleGuestLogin(context);
    return true;
  }
  const match = /^\/v1\/auth\/(bind\/)?(wechat|douyin)$/.exec(url.pathname);
  if (match) {
    await handlePlatform(context, match[2], !!match[1]);
    return true;
  }
  return false;
}

module.exports = { handlePlayerAuthRoutes };
