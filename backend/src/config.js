const path = require("path");

const env = process.env;
const nodeEnv = env.NODE_ENV || "development";
const isProduction = nodeEnv === "production";

const driver = env.DB_DRIVER || (env.DB_HOST ? "mysql" : "memory");
const devLoginEnabled = String(env.DEV_LOGIN_ENABLED || "").toLowerCase() === "true";
const serveAdminWeb = String(env.SERVE_ADMIN_WEB || "").toLowerCase() === "true";
const wechatLoginMock = String(env.WECHAT_LOGIN_MOCK || "").toLowerCase() === "true";
const douyinLoginMock = String(env.DOUYIN_LOGIN_MOCK || "").toLowerCase() === "true";
const gmSelfDeleteEnabled = String(env.GM_SELF_DELETE_ENABLED || "").toLowerCase() === "true";

if (isProduction && driver === "memory") {
  throw new Error("DB_DRIVER=memory is not allowed in production");
}
if (isProduction && devLoginEnabled) {
  throw new Error("DEV_LOGIN_ENABLED must be false in production");
}
if (isProduction && wechatLoginMock) {
  throw new Error("WECHAT_LOGIN_MOCK must be false in production");
}
if (isProduction && douyinLoginMock) {
  throw new Error("DOUYIN_LOGIN_MOCK must be false in production");
}
if (driver === "mysql" && (!env.DB_HOST || !env.DB_NAME || !env.DB_USER)) {
  throw new Error("DB_HOST, DB_NAME and DB_USER are required when DB_DRIVER=mysql");
}

const jwtSecret =
  env.GAME_JWT_SECRET ||
  (isProduction ? "" : "dev-only-insecure-secret-change-me");

if (!jwtSecret) {
  throw new Error("GAME_JWT_SECRET is required");
}

const config = {
  nodeEnv,
  isProduction,
  listenHost: env.LISTEN_HOST || undefined,
  port: Number(env.PORT || 9000),
  driver,
  devLoginEnabled,
  jwtSecret,
  tokenTtlSeconds: Number(env.TOKEN_TTL_SECONDS || 12 * 60 * 60),
  serveAdminWeb,
  adminWebDir: path.resolve(
    env.ADMIN_WEB_DIR || path.join(__dirname, "..", "admin-web")
  ),
  corsOrigin: env.CORS_ORIGIN || "",
  wechat: {
    appId: env.WECHAT_APPID || "",
    appSecret: env.WECHAT_SECRET || "",
    mock: wechatLoginMock,
  },
  douyin: {
    appId: env.DOUYIN_APPID || "",
    appSecret: env.DOUYIN_SECRET || "",
    mock: douyinLoginMock,
  },
  gmSelfDeleteEnabled,
  gmDb: {
    user: env.GM_DB_USER || "",
    password: env.GM_DB_PASSWORD || "",
  },
  db: {
    host: env.DB_HOST || "",
    port: Number(env.DB_PORT || 3306),
    database: env.DB_NAME || "",
    user: env.DB_USER || "",
    password: env.DB_PASSWORD || "",
    connectionLimit: Number(env.DB_POOL_SIZE || 10),
    connectTimeout: Number(env.DB_CONNECT_TIMEOUT_MS || 5000),
  },
};

module.exports = config;
