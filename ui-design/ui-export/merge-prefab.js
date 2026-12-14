const assert = require('node:assert/strict');
const { fileId } = require('./meta');

// 只覆盖设计器控制的属性。保留 Creator 的材质、字体、脚本字段等设置。
const fields = {
    'cc.Node': ['_name', '_active', '_lpos', '_parent'],
    'cc.UITransform': ['_contentSize', '_anchorPoint'],
    'cc.Sprite': ['_spriteFrame', '_sizeMode'],
    'cc.Label': ['_string', '_fontSize', '_actualFontSize', '_lineHeight', '_color'],
};

function visitRefs(value, visit) {
    if (!value || typeof value !== 'object') return;
    if (Object.hasOwn(value, '__id__')) {
        visit(value);
        return;
    }
    for (const child of Object.values(value)) visitRefs(child, visit);
}

function indexPrefab(objects) {
    assert.ok(Array.isArray(objects) && objects[0]?.__type__ === 'cc.Prefab', '文件不是 Cocos Prefab');
    visitRefs(objects, ({ __id__:i }) => {
        assert.ok(Number.isInteger(i) && i >= 0 && i < objects.length && objects[i], '无效的 Prefab 引用 #' + i);
    });
    const byId = new Map();
    const root = objects[0].data.__id__;
    const seen = new Set();
    function register(index, info) {
        const id = objects[info?.__id__]?.fileId;
        if (!id) return;
        assert.ok(!byId.has(id), '重复的 fileId ' + id);
        byId.set(id, { index, info:info.__id__ });
    }
    function walk(i, parent) {
        const n = objects[i];
        assert.ok(n.__type__ === 'cc.Node' && !seen.has(i) && n._parent?.__id__ === parent,
            '节点层级异常 ' + n._name);
        seen.add(i);
        assert.ok(!objects[n._prefab?.__id__]?.instance, '暂不合并嵌套 Prefab 实例 ' + n._name);
        register(i, n._prefab);
        for (const ref of n._components) {
            const c = objects[ref.__id__];
            assert.equal(c.node?.__id__, i, '组件所属节点异常 ' + n._name);
            register(ref.__id__, c.__prefab);
        }
        for (const child of n._children) walk(child.__id__, i);
    }
    walk(root, undefined);
    objects.forEach((item, i) => {
        if (item.__type__ === 'cc.Node') assert.ok(seen.has(i), '游离节点 ' + item._name);
    });
    return { root, byId };
}

// 已从新设计移除的对象不在新索引中，按原生成规则验证归属，不能只凭名字删除。
function originalOwner(page, objects, node) {
    const id = objects[node._prefab?.__id__]?.fileId;
    const parent = objects[node._parent?.__id__];
    const candidates = [[node._name, 'layer'], [null, 'background']];
    if (parent) {
        for (const role of ['text', 'icon', 'panel']) candidates.push([parent._name, role]);
    }
    return candidates.find(owner => fileId(page, owner, 'cc.Node') === id);
}

function mergePrefab(page, old, fresh) {
    const before = indexPrefab(old);
    const after = indexPrefab(fresh);
    const rootId = fileId(page, [null, 'root'], 'cc.Node');
    assert.ok(before.byId.get(rootId)?.index === before.root && after.byId.get(rootId)?.index === after.root,
        '根节点 fileId 不匹配，请检查是否选中了其他 Prefab');

    // 先建立完整映射，再处理脚本、数组、事件列表及前向引用。
    const mapping = new Map([[0, 0]]);
    const removed = new Map();
    for (const [id, a] of before.byId) {
        const b = after.byId.get(id);
        if (!b) continue;
        assert.equal(old[a.index].__type__, fresh[b.index].__type__, '同一 fileId 的类型已改变 ' + id);
        mapping.set(a.index, b.index);
        mapping.set(a.info, b.info);
    }
    const generated = new Set(mapping.keys());
    old.forEach((n, i) => {
        if (n.__type__ !== 'cc.Node' || i === before.root) return;
        const owner = originalOwner(page, old, n);
        if (!owner) return;
        if (!generated.has(i)) {
            removed.set(i, n._name);
            removed.set(n._prefab.__id__, n._name);
        }
        for (const { __id__:j } of n._components) {
            const c = old[j];
            if (generated.has(j)) {
                assert.equal(mapping.get(i), fresh[mapping.get(j)].node.__id__, '组件归属冲突 ' + n._name);
                continue;
            }
            if (fields[c.__type__] && old[c.__prefab?.__id__]?.fileId === fileId(page, owner, c.__type__)) {
                removed.set(j, n._name + '/' + c.__type__);
                removed.set(c.__prefab.__id__, n._name);
            } else if (removed.has(i)) {
                throw new Error('待删除节点 ' + n._name + ' 仍挂有组件 ' + c.__type__);
            }
        }
    });

    const result = fresh.slice();
    old.forEach((_, i) => {
        if (!generated.has(i) && !removed.has(i)) {
            mapping.set(i, result.length);
            result.push(null);
        }
    });
    function remap(value, source) {
        visitRefs(value, ref => {
            const i = ref.__id__;
            assert.ok(mapping.has(i), source + ' 仍引用待删除的 ' + removed.get(i));
            ref.__id__ = mapping.get(i);
        });
        return value;
    }

    // 保留手工添加的子节点和组件在列表中的位置，设计对象之间的顺序以新稿为准。
    function combine(previous, next, key, parent) {
        const refs = next.slice();
        for (const [position, ref] of previous.entries()) {
            const i = ref.__id__;
            if (generated.has(i) || removed.has(i)) continue;
            const item = old[i];
            const conflict = next.some(r => key === '_children'
                ? fresh[r.__id__]._name === item._name
                : fresh[r.__id__].__type__ === item.__type__);
            assert.ok(!conflict, parent + ' 存在同名手工节点或同类组件 ' + (item._name || item.__type__));
            refs.splice(position, 0, { __id__:mapping.get(i) });
        }
        return refs;
    }

    for (const [i, j] of mapping) {
        const previous = structuredClone(old[i]);
        const next = fresh[j];
        const source = previous._name || previous.__type__ || '#' + i;
        if (!next) {
            result[j] = remap(previous, source);
            continue;
        }
        const updates = {};
        for (const key of fields[next.__type__] || []) {
            delete previous[key];
            updates[key] = next[key];
        }
        if (next.__type__ === 'cc.Node') {
            for (const key of ['_children', '_components']) {
                updates[key] = combine(previous[key], next[key], key, source);
                delete previous[key];
            }
        }
        result[j] = { ...next, ...remap(previous, source), ...updates };
    }
    indexPrefab(result);
    return result;
}

module.exports = { mergePrefab };
