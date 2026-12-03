const http = require("http");
const { URL } = require("url");
const config = require("./config");
const { createRepository } = require("./repositories");
const { handleAdminRoutes } = require("./routes/admin");
const { handlePlayerAuthRoutes } = require("./routes/playerAuth");
const { handleGmRoutes } = require("./routes/gm");
const { serveAdminStatic } = require("./static");
const { signGameToken } = require("./lib/jwt");
const { newId } = require("./lib/ids");
const { log } = require("./lib/logger");
const {
  AppError,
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
  return http.createServer(async (req, res) => {
    const startedAt = Date.now();
    const requestId = getRequestId(req);
    const url = new URL(req.url || "/", "http://127.0.0.1");
    const send = (status, body) =>
      sendJson(res, status, body, {
        requestId,
        corsOrigin: cfg.corsOrigin,
      });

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
      if (cfg.corsOrigin) {
        setCorsHeaders(res, cfg.corsOrigin);
        if (req.method === "OPTIONS") {
          res.writeHead(204);
          res.end();
          return;
        }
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

      if (req.method === "POST" && url.pathname === "/v1/auth/dev") {
        if (!cfg.devLoginEnabled) {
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

      const handledPlayerAuth = await handlePlayerAuthRoutes({
        req,
        url,
        repo,
        send,
        cfg,
      });
      if (handledPlayerAuth) return;

      const handledGm = await handleGmRoutes({
        req,
        url,
        repo,
        send,
        cfg,
      });
      if (handledGm) return;

      const handledAdmin = await handleAdminRoutes({
        req,
        url,
        repo,
        send,
      });
      if (handledAdmin) return;

      if (cfg.serveAdminWeb) {
        const served = await serveAdminStatic(req, res, url, cfg.adminWebDir);
        if (served) return;
      }

      throw notFound("NOT_FOUND", "接口不存在");
    } catch (err) {
      if (err instanceof AppError) {
        handleError(res, err, {
          requestId,
          corsOrigin: cfg.corsOrigin,
        });
        return;
      }
      handleError(res, err, {
        requestId,
        corsOrigin: cfg.corsOrigin,
      });
    }
  });
}

async function start() {
  const repo = await createRepository(config);
  const server = createApp({ repo, cfg: config });

  server.listen(config.port, () => {
    log("info", "server_started", {
      port: config.port,
      env: config.nodeEnv,
      driver: config.driver,
      dev_login_enabled: config.devLoginEnabled,
      admin_web_served: config.serveAdminWeb,
    });
  });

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
