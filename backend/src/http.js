const { AppError } = require("./lib/errors");
const { log } = require("./lib/logger");

const MAX_BODY_BYTES = 1024 * 1024;

function setCorsHeaders(res, corsOrigin) {
  if (!corsOrigin) return;
  res.setHeader("Access-Control-Allow-Origin", corsOrigin);
  res.setHeader("Vary", "Origin");
  res.setHeader("Access-Control-Allow-Headers", "Content-Type, Authorization");
  res.setHeader("Access-Control-Allow-Methods", "GET, POST, OPTIONS");
}

function sendJson(res, status, body, { requestId, corsOrigin } = {}) {
  const payload = JSON.stringify(body);
  if (requestId) {
    res.setHeader("x-request-id", requestId);
  }
  setCorsHeaders(res, corsOrigin);
  res.writeHead(status, {
    "Content-Type": "application/json; charset=utf-8",
    "Content-Length": Buffer.byteLength(payload),
  });
  res.end(payload);
}

function readJson(req, maxBytes = MAX_BODY_BYTES) {
  return new Promise((resolve, reject) => {
    let size = 0;
    const chunks = [];
    req.on("data", (chunk) => {
      size += chunk.length;
      if (size > maxBytes) {
        reject(new AppError(413, "PAYLOAD_TOO_LARGE", "请求体过大"));
        req.destroy();
        return;
      }
      chunks.push(chunk);
    });
    req.on("end", () => {
      if (!chunks.length) {
        resolve({});
        return;
      }
      const raw = Buffer.concat(chunks).toString("utf8");
      try {
        const parsed = JSON.parse(raw);
        if (!parsed || typeof parsed !== "object" || Array.isArray(parsed)) {
          reject(new AppError(400, "INVALID_REQUEST", "请求体必须是 JSON 对象"));
          return;
        }
        resolve(parsed);
      } catch {
        reject(new AppError(400, "INVALID_REQUEST", "请求体不是合法 JSON"));
      }
    });
    req.on("error", reject);
  });
}

function handleError(res, err, { requestId, corsOrigin } = {}) {
  if (res.headersSent) {
    res.destroy();
    return;
  }

  if (err instanceof AppError) {
    sendJson(
      res,
      err.status,
      {
        ok: false,
        error: {
          code: err.code,
          message: err.message,
          request_id: requestId,
          ...(err.details ? { details: err.details } : {}),
        },
      },
      { requestId, corsOrigin }
    );
    return;
  }

  log("error", "unhandled_error", {
    request_id: requestId,
    error: err && err.message,
    stack: err && err.stack,
  });
  sendJson(
    res,
    500,
    {
      ok: false,
      error: {
        code: "INTERNAL_ERROR",
        message: "服务器内部错误",
        request_id: requestId,
      },
    },
    { requestId, corsOrigin }
  );
}

module.exports = {
  sendJson,
  readJson,
  handleError,
  setCorsHeaders,
  MAX_BODY_BYTES,
};
