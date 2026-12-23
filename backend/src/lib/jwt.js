const jwt = require("jsonwebtoken");

const ISSUER = "game-auth";
const AUDIENCE = "game-api";

function signGameToken({ idp, sub, platform, playerId, secret, ttlSeconds }) {
  if (!secret) {
    throw new Error("GAME_JWT_SECRET is required");
  }
  if (!idp || !sub) {
    throw new Error("idp and sub are required");
  }

  const now = Math.floor(Date.now() / 1000);
  const token = jwt.sign(
    {
      idp,
      sub,
      ...(playerId ? { player_id: playerId } : {}),
      platform: platform || "unknown",
      typ: idp === "admin" || idp === "dev" ? "admin" : "player",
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
    token,
    expiresAt: new Date((now + ttlSeconds) * 1000).toISOString(),
  };
}

function verifyGameToken(token, secret) {
  return jwt.verify(token, secret, {
    algorithms: ["HS256"],
    issuer: ISSUER,
    audience: AUDIENCE,
  });
}

module.exports = {
  signGameToken,
  verifyGameToken,
};
