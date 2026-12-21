// 玩家显示名规则：
// - 只在首次登录建号时自动命名，后台可以修改；
// - 有平台昵称时优先使用昵称；
// - 没有昵称时按平台生成匿名名，例如 微信玩家A003 / 抖音玩家A003；
// - 之后登录不再修改已存在的名字。

function defaultNamePrefix(issuer) {
  const value = String(issuer || "");
  if (value.startsWith("wechat:")) return "微信玩家";
  if (value.startsWith("douyin:")) return "抖音玩家";
  if (value.startsWith("guest:") || value.startsWith("dev:")) return "匿名玩家";
  return "潮玩玩家";
}

function newDisplayName({ issuer, playerId, providedName }) {
  const provided = Array.from(String(providedName || "").trim()).slice(0, 24).join("");
  if (provided) return provided;
  return `${defaultNamePrefix(issuer)}${String(playerId).slice(-4).toUpperCase()}`;
}

module.exports = {
  defaultNamePrefix,
  newDisplayName,
};
