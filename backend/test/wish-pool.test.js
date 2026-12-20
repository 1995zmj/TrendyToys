const { test } = require("node:test");
const assert = require("node:assert/strict");
const fs = require("node:fs");
const catalog = require("../src/config/tables/Resource.json");
const { buildWishPools } = require("../src/lib/wishPool");

const spec = { name: "月下星愿", enabled: 1, costId: "gem", unitCost: 160, pityCount: 3, pityStars: 4 };
const skins = {
  char001001: { enabled: 1, stars: 3 },
  char001002: { enabled: 1, stars: 4 },
  char001003: { enabled: 1, stars: 5 },
};
const rewards = { char001001: { weight: 0.4 }, char001002: { weight: 0.1 }, char001003: { weight: 0.3 } };
function pool(patch = {}, rows = rewards, skinTable = skins) {
  return buildWishPools({ moon: { ...spec, ...patch } }, { moon: rows }, catalog, skinTable)[0];
}

test("普通和保底都按各自权重公示并抽取，保底包含更高星级，命中即清零", () => {
  const { info, draw } = pool();
  assert.deepEqual(info.rewards.map(r => r.probability), [0.5, 0.125, 0.375]);
  assert.deepEqual(info.rewards.map(r => r.pity_probability), [0, 0.25, 0.75]);
  for (const [misses, sizes] of [[0, [4, 1, 3]], [2, [0, 1, 3]]]) {
    const expected = Object.keys(skins).flatMap((id, i) => Array(sizes[i]).fill(id));
    for (const [index, id] of expected.entries()) {
      const result = draw(1, misses, max => {
        assert.equal(max, expected.length);
        return index;
      });
      assert.deepEqual(result.rewards, [id]);
      assert.equal(result.pity_after, id === "char001001" ? 1 : 0);
      assert.deepEqual(result.pity_draws, misses === 2 ? [1] : []);
    }
  }
  const early = [0, 7, 0, 0, 0];
  assert.deepEqual(draw(5, 0, () => early.shift()), {
    rewards: ["char001001", "char001003", "char001001", "char001001", "char001002"],
    pity_draws: [5], pity_after: 0,
  });
  assert.deepEqual(draw(10, 1, () => 0).pity_draws, [2, 5, 8]);
  assert.deepEqual(pool({ pityCount: 1 }).draw(3, 0, () => 0).pity_draws, [1, 2, 3]);
  const disabled = pool({ pityCount: 0, pityStars: undefined }).draw(10, 0, () => 0);
  assert.deepEqual(disabled, { rewards: Array(10).fill("char001001"), pity_draws: [], pity_after: 0 });
});

test("北京时间按左闭右开判断，空时间不限，停用池不开放", () => {
  const { isOpen } = pool({ startAt: "2024-02-29 00:00:00", endAt: "2024-02-29 00:00:01" });
  const start = Date.parse("2024-02-28T16:00:00Z");
  assert.deepEqual([-1, 0, 999, 1000].map(ms => isOpen(start + ms)), [false, true, true, false]);
  assert.ok(pool({ startAt: "", endAt: "" }).isOpen(start));
  assert.ok(!pool({ enabled: 0 }).isOpen(start));
  for (const startAt of ["2025-02-29 01:00:00", "2026-01-01 24:00:00", "2026-01-01", "12:00", 1]) {
    assert.throws(() => pool({ startAt }), /时间/);
  }
  assert.throws(() => pool({ startAt: "2026-01-01 01:00:00", endAt: "2026-01-01 01:00:00" }), /结束时间/);
});

test("不同奖池、价格、时间、保底条件、奖品权重或星级有不同版本", () => {
  const version = pool().info.pool_version;
  for (const costId of Object.keys(catalog)) assert.equal(pool({ costId }).info.cost_id, costId);
  for (const patch of [{ costId: "coin" }, { unitCost: 1 }, { endAt: "2028-01-01 00:00:00" },
    { pityCount: 10 }, { pityStars: 5 }]) {
    assert.notEqual(pool(patch).info.pool_version, version);
  }
  assert.notEqual(pool({}, { ...rewards, char001001: { weight: 2 } }).info.pool_version, version);
  const changed = { ...skins, char001001: { enabled: 1, stars: 1 } };
  assert.notEqual(pool({}, rewards, changed).info.pool_version, version);
  assert.equal(pool({ pityStars: 5 }).draw(1, 2, () => 0).rewards[0], "char001003");
  const other = buildWishPools({ second: spec }, { second: rewards }, catalog, skins)[0];
  assert.notEqual(other.info.pool_version, version);
});

test("导表、服务启动和云函数构建共用配置校验，拒绝无效奖品、消耗和保底", () => {
  for (const patch of [{ costId: "char001001" }, { enabled: 2 }, { name: " " }, { unitCost: 0 },
    { unitCost: 1.5 }, { unitCost: 429496730 }, { pityCount: -1 }, { pityCount: 1.1 },
    { pityCount: 1000001 }, { pityStars: "4" }, { pityStars: 0 }, { pityStars: 4.5 }, { pityStars: 6 }, { pityStars: "" }]) {
    assert.throws(() => pool(patch));
  }
  for (const weight of [NaN, Infinity, -1, 0, "1", 2 ** 48]) {
    assert.throws(() => pool({}, { ...rewards, char001001: { weight } }), /权重/);
  }
  for (const row of [undefined, { enabled: 0, stars: 4 }, { enabled: 1, stars: "4" },
    { enabled: 1, stars: 0 }, { enabled: 1, stars: 6 }, { enabled: 1, stars: 4.5 }]) {
    assert.throws(() => pool({}, rewards, { ...skins, char001001: row }), /皮肤/);
  }
  assert.throws(() => buildWishPools({}, {}, catalog, skins), /WishPool/);
  assert.throws(() => buildWishPools({ moon: spec }, { other: rewards }, catalog, skins), /未关联/);
  assert.throws(() => buildWishPools({ moon: spec }, { moon: rewards }, {}, skins), /消耗资源/);
  assert.equal(buildWishPools({ moon: spec }, { moon: rewards }, { gem: {} }, skins)[0].info.rewards.length, 3);
  assert.throws(() => pool({ enabled: 0 }, {}), /奖品/);
  assert.throws(() => pool({}, { char001001: { weight: 1 } }), /保底星级/);
});

test("随包 Oops 表的消耗和全部奖品均已写入目录 SQL", () => {
  const { wishItems } = require("../src/modules/wish/service");
  const seed = fs.readFileSync(require.resolve("../database/seeds/003_player_resources.sql"), "utf8");
  for (const item of wishItems) assert.ok(seed.includes("'" + item + "'"), item);
});
