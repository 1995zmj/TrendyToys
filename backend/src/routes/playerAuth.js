const { randomBytes, createHash } = require("node:crypto");
const { AppError, badRequest } = require("../lib/errors");
const { signGameToken } = require("../lib/jwt");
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

async function completePlayerLogin({
  provider,
  issuer,
  subject,
  nickname,
  platform,
  repo,
  send,
  cfg,
  guestKey,
}) {
  const player = await repo.provisionPlayer({
    issuer,
    subject,
    displayName: nickname,
  });
  if (!player) {
    throw new AppError(500, "PLAYER_PROVISION_FAILED", "玩家创建失败");
  }
  log("info", `${provider}_login_player`, {
    player_id: player.player_id,
    is_new: !!player.is_new,
    has_nickname: !!nickname,
  });
  if (player.status === "blocked") {
    throw new AppError(403, "PLAYER_BLOCKED", "该账号已被限制登录");
  }

  const { token, expiresAt } = signGameToken({
    idp: issuer,
    sub: subject,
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
  const issuer = "guest:device";
  if (supplied && !(await repo.getPlayerByIdentity(issuer, subject))) {
    throw new AppError(401, "GUEST_CREDENTIAL_INVALID", "游客账号不存在或凭证已失效");
  }
  await completePlayerLogin({
    provider: "guest", issuer, subject, platform: "guest", repo, send, cfg, guestKey,
  });
}

/**
 * 微信小游戏登录：POST /v1/auth/wechat { code, nickname? }
 */
async function handleWechatLogin({ req, repo, send, cfg }) {
  const body = await readJson(req);
  const code = String(body.code || "").trim();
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

  await completePlayerLogin({
    provider: "wechat",
    issuer: `wechat:${wechat.appId || "mock"}`,
    subject: openid,
    nickname: sanitizeNickname(body.nickname),
    platform: "wechat",
    repo,
    send,
    cfg,
  });
}

/**
 * 抖音小游戏登录：POST /v1/auth/douyin { code?, anonymous_code?, nickname? }
 * code 换 openid；未登录用户可传 anonymous_code 换 anonymous_openid。
 */
async function handleDouyinLogin({ req, repo, send, cfg }) {
  const body = await readJson(req);
  const code = String(body.code || "").trim();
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
  const subject = openid || anonymousOpenid;
  if (!subject) {
    throw new AppError(401, "DOUYIN_LOGIN_FAILED", "抖音登录失败");
  }

  await completePlayerLogin({
    provider: "douyin",
    issuer: `douyin:${douyin.appId || "mock"}`,
    subject,
    nickname: sanitizeNickname(body.nickname),
    platform: "douyin",
    repo,
    send,
    cfg,
  });
}

/**
 * 玩家侧登录。支持游客、微信小游戏和抖音小游戏：
 *   POST /v1/auth/guest   { guest_key? }
 *   POST /v1/auth/wechat  { code, nickname? }
 *   POST /v1/auth/douyin  { code?, anonymous_code?, nickname? }
 * 返回 game_token 和玩家基础信息；不返回 openid / session_key。
 */
async function handlePlayerAuthRoutes({ req, url, repo, send, cfg }) {
  if (req.method !== "POST") {
    return false;
  }
  if (url.pathname === "/v1/auth/guest") {
    await handleGuestLogin({ req, repo, send, cfg });
    return true;
  }
  if (url.pathname === "/v1/auth/wechat") {
    await handleWechatLogin({ req, repo, send, cfg });
    return true;
  }
  if (url.pathname === "/v1/auth/douyin") {
    await handleDouyinLogin({ req, repo, send, cfg });
    return true;
  }
  return false;
}

module.exports = { handlePlayerAuthRoutes };
