const { test } = require("node:test");
const assert = require("node:assert/strict");
const { defaultNamePrefix, newDisplayName } = require("../src/lib/displayName");

test("platform prefixes follow the issuer", () => {
  assert.equal(defaultNamePrefix("wechat:wx123"), "微信玩家");
  assert.equal(defaultNamePrefix("douyin:tt123"), "抖音玩家");
  assert.equal(defaultNamePrefix("guest:abc"), "匿名玩家");
  assert.equal(defaultNamePrefix("dev:tester"), "匿名玩家");
  assert.equal(defaultNamePrefix("other:abc"), "潮玩玩家");
});

test("new player name uses the provided nickname first", () => {
  assert.equal(
    newDisplayName({
      issuer: "wechat:wx123",
      playerId: "11111111-2222-4333-8444-abcdef123456",
      providedName: "  小红  ",
    }),
    "小红"
  );
});

test("new player falls back to platform prefix and id suffix", () => {
  assert.equal(
    newDisplayName({
      issuer: "wechat:wx123",
      playerId: "11111111-2222-4333-8444-abcdef123456",
      providedName: "",
    }),
    "微信玩家3456"
  );
});
