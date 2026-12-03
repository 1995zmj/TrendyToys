const https = require("https");
const { URL } = require("url");
const { AppError } = require("../lib/errors");
const { log } = require("../lib/logger");

// 抖音小游戏 code2Session v2：POST JSON，响应嵌套在 data 里。
// 接口版本/字段以抖音开放平台当前文档为准：
// https://developer.open-douyin.com/docs/resource/zh-CN/mini-game/develop/server/log-in/code-2-session
const CODE2SESSION_URL =
  "https://developer.toutiao.com/api/apps/v2/jscode2session";

function postJson(url, body, timeoutMs = 5000) {
  return new Promise((resolve, reject) => {
    const target = new URL(url);
    const payload = JSON.stringify(body);
    const req = https.request(
      {
        protocol: target.protocol,
        hostname: target.hostname,
        port: target.port || 443,
        path: `${target.pathname}${target.search}`,
        method: "POST",
        headers: {
          "Content-Type": "application/json",
          "Content-Length": Buffer.byteLength(payload),
        },
      },
      (res) => {
        const chunks = [];
        res.on("data", (chunk) => chunks.push(chunk));
        res.on("end", () => {
          const text = Buffer.concat(chunks).toString("utf8");
          if (res.statusCode < 200 || res.statusCode >= 300) {
            reject(new Error(`douyin http ${res.statusCode}`));
            return;
          }
          try {
            resolve(JSON.parse(text));
          } catch {
            reject(new Error("douyin invalid json"));
          }
        });
      }
    );
    req.on("error", reject);
    req.setTimeout(timeoutMs, () => {
      req.destroy(new Error("douyin request timeout"));
    });
    req.write(payload);
    req.end();
  });
}

/**
 * 用 tt.login 的 code 换 openid（或未登录用户的 anonymous_openid）。
 * session_key / unionid 不落库、不返回；客户端只拿 game_token。
 */
async function code2session({
  appId,
  appSecret,
  code,
  anonymousCode,
  mock = false,
  timeoutMs = 5000,
}) {
  if (mock) {
    return {
      openid: code ? "mock-douyin-openid-1" : null,
      anonymousOpenid: !code && anonymousCode ? "mock-douyin-anonymous-1" : null,
      unionid: null,
    };
  }
  if (!appId || !appSecret) {
    throw new AppError(503, "DOUYIN_LOGIN_UNAVAILABLE", "抖音登录暂未开通");
  }
  if (!code && !anonymousCode) {
    throw new AppError(400, "INVALID_REQUEST", "缺少抖音登录凭证");
  }

  const body = { appid: appId, secret: appSecret };
  if (code) body.code = code;
  if (anonymousCode) body.anonymous_code = anonymousCode;

  let data;
  try {
    data = await postJson(CODE2SESSION_URL, body, timeoutMs);
  } catch (err) {
    log("error", "douyin_code2session_failed", {
      error: err && err.message,
    });
    throw new AppError(503, "DOUYIN_SERVICE_UNAVAILABLE", "抖音登录服务暂不可用");
  }

  const errNo = Number(data && data.err_no);
  if (errNo) {
    log("warn", "douyin_code2session_rejected", {
      err_no: errNo,
      err_tips: data && data.err_tips,
    });
    throw new AppError(401, "DOUYIN_LOGIN_FAILED", "抖音登录凭证无效或已过期");
  }

  const payload = (data && data.data) || {};
  const openid = typeof payload.openid === "string" ? payload.openid : "";
  const anonymousOpenid =
    typeof payload.anonymous_openid === "string" ? payload.anonymous_openid : "";
  if (!openid && !anonymousOpenid) {
    throw new AppError(401, "DOUYIN_LOGIN_FAILED", "抖音登录失败");
  }
  return {
    openid: openid || null,
    anonymousOpenid: anonymousOpenid || null,
    unionid: payload.unionid || null,
  };
}

module.exports = { code2session };
