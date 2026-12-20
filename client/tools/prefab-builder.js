/*
 * 极简 Cocos Creator 3.8 prefab 生成器。
 * 仅用于本项目的窗口预制体，不参与游戏构建。
 */
const crypto = require('crypto');

const BASE64_KEYS = 'ABCDEFGHIJKLMNOPQRSTUVWXYZabcdefghijklmnopqrstuvwxyz0123456789+/';
const BUILTIN_SPRITE_FRAME = '7d8f9b89-4fd1-4c9f-a3ab-38ec7cded7ca@f9941';

function compressUuid(uuid) {
    const hex = uuid.replace(/-/g, '');
    let out = hex.slice(0, 5);
    for (let i = 5; i < hex.length; i += 3) {
        const value = parseInt(hex.slice(i, i + 3), 16);
        out += BASE64_KEYS[value >> 6] + BASE64_KEYS[value & 63];
    }
    return out;
}

function fileId() {
    return crypto.randomBytes(16).toString('base64').replace(/[+/=]/g, 'x').slice(0, 22);
}

function color(hexColor, alpha = 255) {
    const clean = hexColor.replace('#', '');
    const r = parseInt(clean.slice(0, 2), 16);
    const g = parseInt(clean.slice(2, 4), 16);
    const b = parseInt(clean.slice(4, 6), 16);
    const a = clean.length >= 8 ? parseInt(clean.slice(6, 8), 16) : alpha;
    return { __type__: 'cc.Color', r, g, b, a };
}

function uiTransform(width, height, anchorX = 0.5, anchorY = 0.5) {
    return {
        __type__: 'cc.UITransform',
        _name: '',
        _objFlags: 0,
        __editorExtras__: {},
        _enabled: true,
        _contentSize: { __type__: 'cc.Size', width, height },
        _anchorPoint: { __type__: 'cc.Vec2', x: anchorX, y: anchorY },
        _id: '',
    };
}

function widget() {
    return {
        __type__: 'cc.Widget',
        _name: '',
        _objFlags: 0,
        __editorExtras__: {},
        _enabled: true,
        _alignFlags: 45,
        _target: null,
        _left: 0,
        _right: 0,
        _top: 0,
        _bottom: 0,
        _horizontalCenter: 0,
        _verticalCenter: 0,
        _isAbsLeft: true,
        _isAbsRight: true,
        _isAbsTop: true,
        _isAbsBottom: true,
        _isAbsHorizontalCenter: true,
        _isAbsVerticalCenter: true,
        _originalWidth: 750,
        _originalHeight: 1334,
        _alignMode: 2,
        _lockFlags: 0,
        _id: '',
    };
}

function label(text, fontSize, hexColor, opts = {}) {
    const lineHeight = opts.lineHeight ?? fontSize + 2;
    return {
        __type__: 'cc.Label',
        _name: '',
        _objFlags: 0,
        __editorExtras__: {},
        _enabled: true,
        _customMaterial: null,
        _srcBlendFactor: 2,
        _dstBlendFactor: 4,
        _color: color(hexColor, opts.alpha ?? 255),
        _string: text,
        _horizontalAlign: 1,
        _verticalAlign: 1,
        _actualFontSize: fontSize,
        _fontSize: fontSize,
        _fontFamily: 'Arial',
        _lineHeight: lineHeight,
        _overflow: 0,
        _enableWrapText: opts.wrap ?? false,
        _font: null,
        _isSystemFontUsed: true,
        _spacingX: 0,
        _isItalic: false,
        _isBold: opts.bold ?? true,
        _isUnderline: false,
        _underlineHeight: 2,
        _cacheMode: 0,
        _enableOutline: false,
        _outlineColor: { __type__: 'cc.Color', r: 0, g: 0, b: 0, a: 255 },
        _outlineWidth: 2,
        _id: '',
    };
}

function sprite(hexColor) {
    return {
        __type__: 'cc.Sprite',
        _name: '',
        _objFlags: 0,
        __editorExtras__: {},
        _enabled: true,
        _customMaterial: null,
        _srcBlendFactor: 2,
        _dstBlendFactor: 4,
        _color: color(hexColor),
        _spriteFrame: {
            __uuid__: BUILTIN_SPRITE_FRAME,
            __expectedType__: 'cc.SpriteFrame',
        },
        _type: 0,
        _fillType: 0,
        _sizeMode: 0,
        _fillCenter: { __type__: 'cc.Vec2', x: 0, y: 0 },
        _fillStart: 0,
        _fillRange: 0,
        _isTrimmedMode: true,
        _useGrayscale: false,
        _atlas: null,
        _id: '',
    };
}

function custom(scriptUuid, fields = {}) {
    return {
        __type__: compressUuid(scriptUuid),
        _name: '',
        _objFlags: 0,
        __editorExtras__: {},
        _enabled: true,
        ...fields,
        _id: '',
    };
}

function node(name, opts = {}) {
    return {
        name,
        pos: opts.pos ?? [0, 0],
        width: opts.width ?? 0,
        height: opts.height ?? 0,
        anchor: opts.anchor ?? [0.5, 0.5],
        active: opts.active !== false,
        components: opts.components ?? [],
        children: opts.children ?? [],
    };
}

// 组件可预先引用尚未分配序号的子节点。构建时再填入 Prefab 内的本地引用。
function nodeRef(desc) {
    return desc.ref ??= { __id__: null };
}

function buildPrefab(prefabName, root, makeFileId = fileId) {
    const arr = [
        {
            __type__: 'cc.Prefab',
            _name: prefabName,
            _objFlags: 0,
            __editorExtras__: {},
            _native: '',
            data: { __id__: 1 },
            optimizationPolicy: 0,
            persistent: false,
        },
    ];

    function addNode(desc, parentIndex) {
        const nodeIndex = arr.length;
        if (desc.ref) desc.ref.__id__ = nodeIndex;
        const nodeObj = { __type__: 'cc.Node' };
        arr.push(nodeObj);

        const componentIds = [];
        for (const comp of desc.components) {
            const compIndex = arr.length;
            arr.push({ ...comp, node: { __id__: nodeIndex } });
            const infoIndex = arr.length;
            arr.push({ __type__: 'cc.CompPrefabInfo', fileId: makeFileId(desc, comp.__type__) });
            arr[compIndex].__prefab = { __id__: infoIndex };
            componentIds.push({ __id__: compIndex });
        }

        const childIds = [];
        for (const child of desc.children) {
            childIds.push({ __id__: addNode(child, nodeIndex) });
        }

        const prefabInfoIndex = arr.length;
        arr.push({
            __type__: 'cc.PrefabInfo',
            root: { __id__: 1 },
            asset: { __id__: 0 },
            fileId: makeFileId(desc, 'cc.Node'),
            instance: null,
            targetOverrides: null,
        });

        Object.assign(nodeObj, {
            _name: desc.name,
            _objFlags: 0,
            __editorExtras__: {},
            _parent: parentIndex == null ? null : { __id__: parentIndex },
            _children: childIds,
            _active: desc.active,
            _components: componentIds,
            _prefab: { __id__: prefabInfoIndex },
            _lpos: { __type__: 'cc.Vec3', x: desc.pos[0], y: desc.pos[1], z: 0 },
            _lrot: { __type__: 'cc.Quat', x: 0, y: 0, z: Math.sin((desc.angle || 0) * Math.PI / 360),
                w: Math.cos((desc.angle || 0) * Math.PI / 360) },
            _lscale: { __type__: 'cc.Vec3', x: 1, y: 1, z: 1 },
            _mobility: 0,
            _layer: 33554432,
            _euler: { __type__: 'cc.Vec3', x: 0, y: 0, z: desc.angle || 0 },
            _id: '',
        });

        return nodeIndex;
    }

    addNode(root, null);
    return arr;
}

module.exports = {
    color,
    uiTransform,
    widget,
    label,
    sprite,
    custom,
    node,
    nodeRef,
    buildPrefab,
    compressUuid,
};
