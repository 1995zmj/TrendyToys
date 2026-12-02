const SHANGHAI_OFFSET_MS = 8 * 60 * 60 * 1000;

/**
 * Returns the UTC [start, end) range for "today" in Asia/Shanghai.
 * China has no DST, so a fixed +08:00 offset is correct.
 */
function shanghaiDayRangeUtc(now = new Date()) {
  const shanghai = new Date(now.getTime() + SHANGHAI_OFFSET_MS);
  const year = shanghai.getUTCFullYear();
  const month = shanghai.getUTCMonth();
  const day = shanghai.getUTCDate();
  const start = new Date(Date.UTC(year, month, day) - SHANGHAI_OFFSET_MS);
  const end = new Date(start.getTime() + 24 * 60 * 60 * 1000);
  return { start, end };
}

function toIso(value) {
  if (!value) return null;
  return value instanceof Date ? value.toISOString() : new Date(value).toISOString();
}

module.exports = {
  shanghaiDayRangeUtc,
  toIso,
  SHANGHAI_OFFSET_MS,
};
