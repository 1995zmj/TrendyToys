class AppError extends Error {
  constructor(status, code, message, details) {
    super(message);
    this.name = "AppError";
    this.status = status;
    this.code = code;
    this.details = details;
  }
}

function badRequest(code, message, details) {
  return new AppError(400, code, message, details);
}

function unauthenticated(message = "未登录") {
  return new AppError(401, "UNAUTHENTICATED", message);
}

function forbidden(code = "FORBIDDEN", message = "无权限") {
  return new AppError(403, code, message);
}

function notFound(code = "NOT_FOUND", message = "资源不存在") {
  return new AppError(404, code, message);
}

function conflict(code, message, details) {
  return new AppError(409, code, message, details);
}

module.exports = {
  AppError,
  badRequest,
  unauthenticated,
  forbidden,
  notFound,
  conflict,
};
