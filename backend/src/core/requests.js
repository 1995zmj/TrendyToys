const { badRequest } = require("../lib/errors");

function parseKey(key) {
  if (typeof key !== "string" || !/^[A-Za-z0-9_.:-]{1,128}$/.test(key)) {
    throw badRequest("INVALID_REQUEST", "request_key 格式不正确");
  }
  return key;
}

function historyQuery(params) {
  for (const key of params.keys()) {
    if (!["limit", "request_key"].includes(key) || params.getAll(key).length !== 1) {
      throw badRequest("INVALID_REQUEST", "查询参数无效");
    }
  }
  const limit = params.get("limit") ?? "20";
  if (!/^[1-9]\d?$/.test(limit) || Number(limit) > 50) {
    throw badRequest("INVALID_REQUEST", "limit 必须为 1 到 50 的整数");
  }
  return {
    limit: Number(limit),
    requestKey: params.has("request_key") ? parseKey(params.get("request_key")) : null,
  };
}

module.exports = { parseKey, historyQuery };
