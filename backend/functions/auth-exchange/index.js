const tcb = require("@cloudbase/node-sdk");
const jwt = require("jsonwebtoken");

const ISSUER = "game-auth";
const AUDIENCE = "game-api";

exports.main = async (event) => {
  const env = process.env.TCB_ENV || process.env.CLOUDBASE_ENV_ID;
  if (!env) {
    throw new Error("TCB_ENV is required");
  }

  const app = tcb.init({ env });
  const auth = app.auth();
  const { uid, openId, appId, customUserId } = auth.getUserInfo();

  if (!uid) {
    return {
      ok: false,
      error: {
        code: "UNAUTHENTICATED",
        message: "当前调用者未登录",
      },
    };
  }

  const secret = process.env.GAME_JWT_SECRET;
  if (!secret) {
    throw new Error("GAME_JWT_SECRET is required");
  }

  const ttlSeconds = Number(process.env.TOKEN_TTL_SECONDS || 12 * 60 * 60);
  const now = Math.floor(Date.now() / 1000);
  const platform =
    event && event.platform === "wechat" ? "web-wechat" : "web-password";

  const gameToken = jwt.sign(
    {
      idp: "cloudbase",
      sub: uid,
      platform,
      typ: "player",
    },
    secret,
    {
      algorithm: "HS256",
      issuer: ISSUER,
      audience: AUDIENCE,
      expiresIn: ttlSeconds,
    }
  );

  return {
    ok: true,
    data: {
      game_token: gameToken,
      expires_at: new Date((now + ttlSeconds) * 1000).toISOString(),
      platform,
      // Do not return openId/appId/customUserId to the client.
    },
  };
};
