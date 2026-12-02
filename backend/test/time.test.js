const test = require("node:test");
const assert = require("node:assert/strict");
const { shanghaiDayRangeUtc } = require("../src/lib/time");

test("shanghaiDayRangeUtc uses Asia/Shanghai midnight", () => {
  const beforeMidnight = shanghaiDayRangeUtc(new Date("2026-12-02T15:59:59.000Z"));
  assert.equal(beforeMidnight.start.toISOString(), "2026-12-01T16:00:00.000Z");
  assert.equal(beforeMidnight.end.toISOString(), "2026-12-02T16:00:00.000Z");

  const afterMidnight = shanghaiDayRangeUtc(new Date("2026-12-02T16:00:00.000Z"));
  assert.equal(afterMidnight.start.toISOString(), "2026-12-02T16:00:00.000Z");
  assert.equal(afterMidnight.end.toISOString(), "2026-12-03T16:00:00.000Z");
});
