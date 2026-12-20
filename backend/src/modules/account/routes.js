const { readJson } = require("../../http");
const { verifyGameToken } = require("../../lib/jwt");
const { getBearerToken } = require("../../auth");
const { unauthenticated, forbidden } = require("../../lib/errors");
const { GUEST_ISSUER } = require("./binding");
const { loginGuest, loginPlatform } = require("./service");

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

async function handlePlayerAuthRoutes({ req, url, repo, send, cfg }) {
  if (req.method !== "POST") return false;
  if (url.pathname === "/v1/auth/guest") {
    send(200, { ok: true, data: await loginGuest(repo, cfg, await readJson(req)) });
    return true;
  }
  const match = /^\/v1\/auth\/(bind\/)?(wechat|douyin)$/.exec(url.pathname);
  if (!match) return false;
  const guestSubject = match[1] ? requireGuestSubject(req, cfg) : null;
  const data = await loginPlatform(repo, cfg, await readJson(req), match[2], guestSubject);
  send(200, { ok: true, data });
  return true;
}

module.exports = { handlePlayerAuthRoutes };
