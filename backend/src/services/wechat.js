const https = require("https");
const { URL } = require("url");
const { AppError } = require("../lib/errors");
const { log } = require("../lib/logger");

const CODE2SESSION_URL = "https://api.weixin.qq.com/sns/jscode2session";

function requestJson(url, timeoutMs = 5000) {
  return new Promise((resolve, reject) => {
    const req = https.get(url, (res) => {
      const chunks = [];
      res.on("data", (chunk) => chunks.push(chunk));
      res.on("end", () => {
        const body = Buffer.concat(chunks).toString("utf8");
        if (res.statusCode < 200 || res.statusCode >= 300) {
          reject(new Error(`wechat http ${res.statusCode}`));
          return;
        }
        try {
          resolve(JSON.parse(body));
        } catch {
          reject(new Error("wechat invalid json"));
        }
      });
    });
    req.on("error", reject);
    req.setTimeout(timeoutMs, () => {
      req.destroy(new Error("wechat request timeout"));
    });
  });
}

/**
 * 用 wx.login 的 code 换 openid。
 * session_key 只用于服务端解密，本接口不落库、不返回。
 */
async function code2session({ appId, appSecret, code, mock = false, timeoutMs = 5000 }) {
  if (mock) {
    return { openid: "mock-openid-1", unionid: null };
  }
  if (!appId || !appSecret) {
    throw new AppError(503, "WECHAT_LOGIN_UNAVAILABLE", "微信登录暂未开通");
  }

  let data;
  try {
    const url = new URL(CODE2SESSION_URL);
    url.searchParams.set("appid", appId);
    url.searchParams.set("secret", appSecret);
    url.searchParams.set("js_code", code);
    url.searchParams.set("grant_type", "authorization_code");
    data = await requestJson(url.toString(), timeoutMs);
  } catch (err) {
    log("error", "wechat_code2session_failed", {
      error: err && err.message,
    });
    throw new AppError(503, "WECHAT_SERVICE_UNAVAILABLE", "微信登录服务暂不可用");
  }

  const errcode = Number(data && data.errcode);
  if (errcode) {
    log("warn", "wechat_code2session_rejected", {
      errcode,
      errmsg: data && data.errmsg,
    });
    throw new AppError(401, "WECHAT_LOGIN_FAILED", "微信登录凭证无效或已过期");
  }
  const openid = data && data.openid;
  if (!openid || typeof openid !== "string") {
    throw new AppError(401, "WECHAT_LOGIN_FAILED", "微信登录失败");
  }
  return { openid, unionid: data.unionid || null };
}

module.exports = { code2session };
