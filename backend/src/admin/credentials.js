// Deployment-generated, high-entropy credential. Roles still come from game_admins.
function readAdminLogin(env) {
  const username = env.ADMIN_LOGIN_USER;
  const digest = env.ADMIN_LOGIN_SHA256;
  if (!username && !digest) return null;
  if (!/^[a-zA-Z0-9._@-]{1,64}$/.test(username || "") || !/^[a-f0-9]{64}$/i.test(digest || "")) {
    throw new Error("ADMIN_LOGIN_USER and a hex ADMIN_LOGIN_SHA256 are required together");
  }
  return { username, hash: Buffer.from(digest, "hex") };
}

module.exports = { readAdminLogin };
