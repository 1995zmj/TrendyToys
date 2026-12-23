const fs = require("fs/promises");
const path = require("path");

const CONTENT_TYPES = {
  ".html": "text/html; charset=utf-8",
  ".js": "text/javascript; charset=utf-8",
  ".css": "text/css; charset=utf-8",
  ".json": "application/json; charset=utf-8",
  ".svg": "image/svg+xml",
  ".png": "image/png",
  ".ico": "image/x-icon",
};

function isInside(baseDir, target) {
  const base = path.resolve(baseDir);
  const resolved = path.resolve(target);
  return resolved === base || resolved.startsWith(base + path.sep);
}

async function serveAdminStatic(req, res, url, { adminWebDir, devLoginEnabled, isProduction }) {
  if (req.method !== "GET" && req.method !== "HEAD") {
    return false;
  }

  if (url.pathname === "/admin") {
    res.writeHead(301, { Location: "/admin/" });
    res.end();
    return true;
  }

  if (!url.pathname.startsWith("/admin/")) {
    return false;
  }

  // Node 直接托管时使用根路径 API。独立静态部署使用 admin-web/config.js。
  if (url.pathname === "/admin/config.js") {
    const config = { apiBase: "", devLogin: Boolean(devLoginEnabled && !isProduction) };
    res.writeHead(200, { "Content-Type": CONTENT_TYPES[".js"], "Cache-Control": "no-store" });
    res.end(req.method === "HEAD" ? undefined : `window.ADMIN_CONFIG = ${JSON.stringify(config)};`);
    return true;
  }

  const relative = decodeURIComponent(url.pathname.slice("/admin/".length)) || "index.html";
  const target = path.resolve(adminWebDir, relative);
  if (!isInside(adminWebDir, target)) {
    res.writeHead(403, { "Content-Type": "text/plain; charset=utf-8" });
    res.end("Forbidden");
    return true;
  }

  let filePath = target;
  try {
    const stat = await fs.stat(filePath);
    if (stat.isDirectory()) {
      filePath = path.join(filePath, "index.html");
    }
    const data = await fs.readFile(filePath);
    const ext = path.extname(filePath).toLowerCase();
    res.writeHead(200, {
      "Content-Type": CONTENT_TYPES[ext] || "application/octet-stream",
      "Cache-Control": "no-cache",
      "Content-Length": data.length,
    });
    if (req.method === "HEAD") {
      res.end();
    } else {
      res.end(data);
    }
    return true;
  } catch {
    res.writeHead(404, { "Content-Type": "text/plain; charset=utf-8" });
    res.end("Not Found");
    return true;
  }
}

module.exports = { serveAdminStatic };
