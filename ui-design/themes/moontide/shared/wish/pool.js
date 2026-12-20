'use strict';

function createWishPreview({ roster, pools }) {
    const outfits = new Map(roster.map(character => [character, character.skins.map(skin => ({ character, skin }))]));
    const all = [...outfits.values()].flat();
    const byId = new Map(all.map(item => [item.character.id + item.skin.id, item]));
    const enabled = pools.filter(pool => pool.enabled).map(pool => ({
        ...pool, misses: 0, rates: pool.rates.map(rate => ({ ...byId.get(rate.id), ...rate })),
    }));
    const collectible = new Set(enabled.flatMap(pool => pool.rates.map(rate => rate.id))).size;
    // 时间不限时，客户端的 ±Infinity 序列化到离线脚本后是 null。
    function at(now = Date.now()) {
        const open = enabled.filter(p => (p.startMs ?? -Infinity) <= now && now < (p.endMs ?? Infinity));
        const available = new Set(open.flatMap(p => p.rates.map(rate => rate.skin)));
        const next = Math.min(Infinity, ...enabled.flatMap(p => [p.startMs, p.endMs]).filter(t => t != null && t > now));
        return { pool: open[0], available, next, all, collectible };
    }
    return { outfits, at };
}

// 每个奖池只在当前网页保留模拟进度。达标奖品由客户端按星级筛选。
function drawPreview(pool, count, rng = Math.random) {
    if (!pool) return;
    const guaranteed = pool.rates.filter(rate => rate.pityPercent != null);
    const results = new Map();
    for (let i = 0; i < count; i++) {
        const forced = pool.pityCount > 0 && pool.misses + 1 >= pool.pityCount;
        const rates = forced ? guaranteed : pool.rates;
        let roll = rng() * rates.reduce((sum, rate) => sum + rate.weight, 0);
        const hit = rates.find(rate => (roll -= rate.weight) < 0) || rates.at(-1);
        if (pool.pityCount) pool.misses = guaranteed.includes(hit) ? 0 : pool.misses + 1;
        results.set(hit, (results.get(hit) || 0) + 1);
    }
    return results;
}

if (typeof module !== 'undefined') module.exports = { createWishPreview, drawPreview };
