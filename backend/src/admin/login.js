const { createHash, timingSafeEqual } = require("node:crypto");
const { isIP } = require("node:net");
const { LOOPBACK, readJson } = require("../http");
const { AppError, notFound, unauthenticated } = require("../lib/errors");
const { signGameToken } = require("../lib/jwt");

const WINDOW_MS = 60_000;
const MAX_FAILURES = 5;
const MAX_CLIENTS = 2048;

function createAdminLogin(repo, cfg) {
  const failures = new Map();
  return async function loginAdmin(req, res) {
    const login = cfg.adminLogin;
    if (!login) throw notFound("NOT_FOUND", "接口不存在");

    const { username, password } = await readJson(req, 2048);
    // Nginx overwrites X-Real-IP. Never accept forwarded IPs on public connections.
    const peer = req.socket.remoteAddress;
    const forwarded = req.headers["x-real-ip"];
    const ip = LOOPBACK.has(peer) && isIP(forwarded) ? forwarded : peer;
    const now = Date.now();
    // Entries retain insertion order because their expiry is fixed on first failure.
    for (const [key, entry] of failures) {
      if (entry.until > now) break;
      failures.delete(key);
    }
    const attempt = failures.get(ip);
    if (attempt ? attempt.count >= MAX_FAILURES : failures.size >= MAX_CLIENTS) {
      const retryAt = (attempt || failures.values().next().value).until;
      res.setHeader("Retry-After", Math.ceil((retryAt - now) / 1000));
      throw new AppError(429, "TOO_MANY_ATTEMPTS", "登录尝试过多，请稍后再试");
    }

    const validFormat = typeof password === "string" && /^[\x21-\x7e]{32,256}$/.test(password);
    const hash = createHash("sha256").update(validFormat ? password : "").digest();
    const matches = timingSafeEqual(hash, login.hash) && validFormat && username === login.username;
    const admin = matches && await repo.getAdminByAuthUid(login.username);
    if (!admin?.enabled) {
      const previous = failures.get(ip);
      if (previous) previous.count++;
      else if (failures.size < MAX_CLIENTS) failures.set(ip, { count: 1, until: Date.now() + WINDOW_MS });
      throw unauthenticated("用户名或密码不正确，或账号已停用");
    }
    failures.delete(ip);
    const { token, expiresAt } = signGameToken({
      idp: "admin", sub: login.username, platform: "web-password",
      secret: cfg.jwtSecret, ttlSeconds: Math.min(cfg.tokenTtlSeconds, 3600),
    });
    return { game_token: token, expires_at: expiresAt, platform: "web-password" };
  };
}

module.exports = { createAdminLogin };
