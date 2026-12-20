'use strict';

const { readFileSync } = require('node:fs');
const { join } = require('node:path');
const { isDeepStrictEqual } = require('node:util');
const { custom, nodeRef } = require('./prefab-builder');

// 两份设计稿仅在导出阶段相遇。保留竖屏节点及其组件，只记录横屏排版差异。
function adaptiveLayout(portrait, landscape) {
    const changes = [], targets = [], frames = [];
    function record(node, change) {
        targets.push(nodeRef(node));
        changes.push(change);
    }

    function merge(node, wide, path) {
        const change = { path };
        if (!isDeepStrictEqual(node.pos, wide.pos)) change.pos = wide.pos;
        if ((node.angle || 0) !== (wide.angle || 0)) change.angle = wide.angle || 0;
        if (node.active !== wide.active || node.components.length !== wide.components.length) {
            throw Error('横竖屏初始状态或组件不一致 ' + path);
        }
        for (const [i, base] of node.components.entries()) {
            const other = wide.components[i];
            if (isDeepStrictEqual(base, other)) continue;
            const normalized = { ...other };
            switch (base.__type__) {
                case 'cc.UITransform':
                    change.size = [other._contentSize.width, other._contentSize.height];
                    normalized._contentSize = base._contentSize;
                    break;
                case 'cc.Label':
                    change.font = [other._fontSize, other._lineHeight];
                    normalized._fontSize = base._fontSize;
                    normalized._actualFontSize = base._actualFontSize;
                    normalized._lineHeight = base._lineHeight;
                    break;
                case 'cc.Sprite':
                    if (other._spriteFrame && base._spriteFrame) {
                        const frame = other._spriteFrame;
                        const index = frames.findIndex(item => item.__uuid__ === frame.__uuid__);
                        change.frame = index < 0 ? frames.push(frame) - 1 : index;
                        normalized._spriteFrame = base._spriteFrame;
                    }
                    break;
            }
            // 文案、交互、可见性等由业务维护，避免以后新增设计差异时静默丢失。
            if (!isDeepStrictEqual(base, normalized)) throw Error('未处理的横竖屏组件差异 ' + path + ' ' + base.__type__);
        }
        if (Object.keys(change).length > 1) record(node, change);

        const common = new Map(node.children.map(child => [child.name, child]));
        if (common.size !== node.children.length || new Set(wide.children.map(c => c.name)).size !== wide.children.length) {
            throw Error('布局存在同级重名节点 ' + path);
        }
        let index = 0;
        const children = wide.children.map(other => {
            const child = common.get(other.name);
            const key = path ? path + '/' + other.name : other.name;
            if (!child) {
                // 横屏独有的入口仅切换父节点，保留红点等子节点的业务状态。
                if (!other.active) throw Error('横屏专属节点需要可见的根节点 ' + key);
                other.active = false;
                record(other, { path: key, landscapeOnly: true });
                return other;
            }
            if (child !== node.children[index++]) throw Error('横竖屏节点顺序不同 ' + key);
            merge(child, other, key);
            return child;
        });
        if (index !== common.size) throw Error('横屏设计缺少竖屏节点 ' + path);
        node.children = children;
    }

    portrait.name = 'Layout';
    portrait.active = landscape.active = true;
    merge(portrait, landscape, '');
    const meta = join(__dirname, '../assets/script/game/ui/AdaptiveLayout.ts.meta');
    portrait.components.push(custom(JSON.parse(readFileSync(meta, 'utf8')).uuid,
        { targets, frames, changesJson: JSON.stringify(changes) }));
    return portrait;
}

module.exports = { adaptiveLayout };
