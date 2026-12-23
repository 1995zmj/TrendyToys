const { verifyGameToken } = require("./lib/jwt");
const { unauthenticated, forbidden } = require("./lib/errors");

function getBearerToken(req) {
  const header = req.headers["authorization"] || "";
  const match = /^Bearer\s+(.+)$/i.exec(header);
  return match ? match[1].trim() : "";
}

async function authenticateAdmin(req, repo, cfg) {
  const token = getBearerToken(req);
  if (!token) {
    throw unauthenticated();
  }

  let payload;
  try {
    payload = verifyGameToken(token, cfg.jwtSecret);
  } catch {
    throw unauthenticated("登录态无效或已过期");
  }

  if (payload.idp === "dev" && (!cfg.devLoginEnabled || cfg.isProduction)) {
    throw unauthenticated("开发登录已关闭");
  }
  if (payload.typ !== "admin" || !["admin", "dev"].includes(payload.idp)) {
    throw forbidden("FORBIDDEN", "不支持的登录来源");
  }
  if (payload.idp === "admin" && (!cfg.adminLogin || payload.sub !== cfg.adminLogin.username)) {
    throw unauthenticated("登录态无效或已过期");
  }

  const admin = await repo.getAdminByAuthUid(payload.sub);
  if (!admin) {
    throw forbidden("FORBIDDEN", "当前账号不是管理员");
  }
  if (!admin.enabled) {
    throw forbidden("ADMIN_DISABLED", "管理员已被禁用");
  }

  return admin;
}

function requireAdminWrite(admin) {
  if (!admin) throw forbidden("FORBIDDEN", "管理员不存在");
  if (!admin.enabled) throw forbidden("ADMIN_DISABLED", "管理员已被禁用");
  if (admin.role !== "owner" && admin.role !== "operator") {
    throw forbidden("FORBIDDEN", "当前角色只能查看玩家信息");
  }
}

module.exports = {
  authenticateAdmin,
  requireAdminWrite,
  getBearerToken,
};
