const config = require("./config");
const { verifyGameToken } = require("./lib/jwt");
const { unauthenticated, forbidden } = require("./lib/errors");

function getBearerToken(req) {
  const header = req.headers["authorization"] || "";
  const match = /^Bearer\s+(.+)$/i.exec(header);
  return match ? match[1].trim() : "";
}

async function authenticateAdmin(req, repo) {
  const token = getBearerToken(req);
  if (!token) {
    throw unauthenticated();
  }

  let payload;
  try {
    payload = verifyGameToken(token, config.jwtSecret);
  } catch {
    throw unauthenticated("登录态无效或已过期");
  }

  if (payload.idp === "dev" && !config.devLoginEnabled) {
    throw unauthenticated("开发登录已关闭");
  }
  if (payload.idp !== "cloudbase" && payload.idp !== "dev") {
    throw forbidden("FORBIDDEN", "不支持的登录来源");
  }

  const admin = await repo.getAdminByAuthUid(payload.sub);
  if (!admin) {
    throw forbidden("FORBIDDEN", "当前账号不是管理员");
  }
  if (!admin.enabled) {
    throw forbidden("ADMIN_DISABLED", "管理员已被禁用");
  }

  return { admin, payload };
}

function requireGrantRole(admin) {
  if (admin.role !== "owner" && admin.role !== "operator") {
    throw forbidden("FORBIDDEN", "当前角色不能发放积分");
  }
}

module.exports = {
  authenticateAdmin,
  requireGrantRole,
  getBearerToken,
};
