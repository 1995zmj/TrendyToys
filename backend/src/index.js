const http = require("http");
const { once } = require("node:events");
const { URL } = require("url");
const config = require("./config");
const { createRepository } = require("./repositories");
const { handleAdminRoutes } = require("./admin/routes");
const { createAdminLogin } = require("./admin/login");
const { handlePlayerAuthRoutes } = require("./modules/account/routes");
const { handleWishRoutes } = require("./modules/wish/routes");
const { handleInventoryRoutes } = require("./modules/inventory/routes");
const { handlePointsRoutes } = require("./modules/points/routes");
const { handleGmRoutes } = require("./admin/gm");
const { serveAdminStatic } = require("./static");
const { signGameToken } = require("./lib/jwt");
const { newId } = require("./lib/ids");
const { log } = require("./lib/logger");
const {
  badRequest,
  notFound,
} = require("./lib/errors");
const {
  sendJson,
  readJson,
  handleError,
  setCorsHeaders,
} = require("./http");

function getRequestId(req) {
  const header = req.headers["x-request-id"];
  if (typeof header === "string" && header.length > 0 && header.length <= 100) {
    return header;
  }
  return newId();
}

function createApp({ repo, cfg = config }) {
  const loginAdmin = createAdminLogin(repo, cfg);
  return http.createServer(async (req, res) => {
    const startedAt = Date.now();
    const requestId = getRequestId(req);
    const url = new URL(req.url || "/", "http://127.0.0.1");
    const send = (status, body) => sendJson(res, status, body, { requestId });

    res.on("finish", () => {
      log("info", "request", {
        request_id: requestId,
        method: req.method,
        path: url.pathname,
        status: res.statusCode,
        duration_ms: Date.now() - startedAt,
      });
    });

    try {
      if (setCorsHeaders(req, res, cfg) && req.method === "OPTIONS") {
        res.writeHead(204);
        res.end();
        return;
      }

      if (req.method === "GET" && url.pathname === "/healthz") {
        send(200, { ok: true, data: { status: "ok" } });
        return;
      }

      if (req.method === "GET" && url.pathname === "/readyz") {
        try {
          await repo.ping();
          send(200, { ok: true, data: { status: "ready", db: "ok" } });
        } catch (err) {
          log("error", "db_not_ready", {
            request_id: requestId,
            error: err && err.message,
          });
          send(503, {
            ok: false,
            error: {
              code: "DB_UNAVAILABLE",
              message: "数据库暂不可用",
              request_id: requestId,
            },
          });
        }
        return;
      }

      if (url.pathname.startsWith("/v1/")) {
        res.setHeader("Cache-Control", "no-store");
      }

      if (req.method === "POST" && url.pathname === "/v1/auth/admin") {
        send(200, { ok: true, data: await loginAdmin(req, res) });
        return;
      }

      if (req.method === "POST" && url.pathname === "/v1/auth/dev") {
        if (!cfg.devLoginEnabled || cfg.isProduction) {
          throw notFound("NOT_FOUND", "接口不存在");
        }
        const body = await readJson(req);
        const subject = String(body.subject || "dev-admin").trim();
        if (!/^[A-Za-z0-9._-]{1,64}$/.test(subject)) {
          throw badRequest("INVALID_REQUEST", "subject 格式不正确");
        }
        const { token, expiresAt } = signGameToken({
          idp: "dev",
          sub: subject,
          platform: "dev",
          secret: cfg.jwtSecret,
          ttlSeconds: cfg.tokenTtlSeconds,
        });
        send(200, {
          ok: true,
          data: {
            game_token: token,
            expires_at: expiresAt,
            platform: "dev",
          },
        });
        return;
      }

      const context = { req, res, url, repo, send, cfg };
      if (await handlePlayerAuthRoutes(context)) return;
      if (await handleInventoryRoutes(context)) return;
      if (await handlePointsRoutes(context)) return;
      if (await handleWishRoutes(context)) return;
      if (await handleGmRoutes(context)) return;
      if (await handleAdminRoutes(context)) return;

      if (cfg.serveAdminWeb) {
        const served = await serveAdminStatic(req, res, url, cfg);
        if (served) return;
      }

      throw notFound("NOT_FOUND", "接口不存在");
    } catch (err) {
      handleError(res, err, { requestId });
    }
  });
}

async function start() {
  const repo = await createRepository(config);
  const server = createApp({ repo, cfg: config });

  try {
    server.listen(config.port, config.listenHost);
    await once(server, "listening");
  } catch (err) {
    await repo.close();
    if (err.code === "EADDRINUSE" && config.nodeEnv === "development") {
      throw new Error(`端口 ${config.port} 已被占用，请检查本地服务是否已启动，或修改 backend/.env 的 PORT 并同步客户端预览地址。`);
    }
    throw err;
  }
  log("info", "server_started", {
    port: config.port,
    env: config.nodeEnv,
    driver: config.driver,
    dev_login_enabled: config.devLoginEnabled,
    admin_web_served: config.serveAdminWeb,
  });
  if (config.nodeEnv === "development") {
    const { address, port } = server.address();
    const host = address === "::" || address === "0.0.0.0" ? "127.0.0.1" : address;
    const base = `http://${host.includes(":") ? `[${host}]` : host}:${port}`;
    console.log(`就绪检查 ${base}/readyz`);
    if (config.serveAdminWeb) console.log(`管理后台 ${base}/admin/`);
  }

  let shuttingDown = false;
  const shutdown = async (signal) => {
    if (shuttingDown) return;
    shuttingDown = true;
    log("info", "server_shutdown", { signal });
    server.close(async () => {
      try {
        await repo.close();
      } finally {
        process.exit(0);
      }
    });
  };

  process.on("SIGINT", () => shutdown("SIGINT"));
  process.on("SIGTERM", () => shutdown("SIGTERM"));
}

if (require.main === module) {
  start().catch((err) => {
    log("error", "server_start_failed", {
      error: err && err.message,
      stack: err && err.stack,
    });
    process.exit(1);
  });
}

module.exports = {
  createApp,
  start,
};
