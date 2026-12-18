'use strict';

// Runtime-only Spine 4.2 binary. The header's nonessential bit must be false.
function floats(w, object, keys) {
    for (const key of keys) w.float(object[key]);
}

function ordinal(options, value) {
    const code = options.indexOf(value);
    if (code < 0) throw new Error(`Unsupported Spine value: ${value}`);
    return code;
}

function indices(w, table, names = []) {
    w.uint(names.length);
    for (const name of names) w.index(table, name);
}

function constraints(w, data) {
    for (const kind of ['ik', 'transform', 'path']) {
        w.uint(data[kind].length);
        for (const c of data[kind]) {
            w.string(c.name);
            w.uint(c.order);
            if (kind === 'path') w.bool(c.skin);
            indices(w, data.bones, c.bones);
            w.index(kind === 'path' ? data.slots : data.bones, c.target);
            // Emit all optional float fields explicitly, including zeroes.
            if (kind === 'ik') {
                w.byte(0xe0 | c.skin | (c.bendPositive << 1) | (c.compress << 2) | (c.stretch << 3) | (c.uniform << 4));
                floats(w, c, ['mix', 'softness']);
            } else if (kind === 'transform') {
                w.byte(0xf8 | c.skin | (c.local << 1) | (c.relative << 2));
                floats(w, c, ['rotation', 'x', 'y', 'scaleX', 'scaleY']);
                w.byte(0x7f);
                floats(w, c, ['shearY', 'mixRotate', 'mixX', 'mixY', 'mixScaleX', 'mixScaleY', 'mixShearY']);
            } else {
                const position = ordinal(['fixed', 'percent'], c.positionMode);
                const spacing = ordinal(['length', 'fixed', 'percent', 'proportional'], c.spacingMode);
                const rotate = ordinal(['tangent', 'chain', 'chainScale'], c.rotateMode);
                w.byte(0x80 | position | (spacing << 1) | (rotate << 3));
                floats(w, c, ['rotation', 'position', 'spacing', 'mixRotate', 'mixX', 'mixY']);
            }
        }
    }
    w.uint(0); // No physics constraints in Spine 4.1.
}

function vertices(w, values, count, weighted) {
    w.uint(count);
    if (!weighted) {
        for (const v of values) w.float(v);
        return;
    }
    let index = 0;
    for (let i = 0; i < count; i++) {
        const n = values[index++];
        w.uint(n);
        for (let j = 0; j < n; j++) {
            w.uint(values[index++]); // bone
            w.float(values[index++]); // x
            w.float(values[index++]); // y
            w.float(values[index++]); // weight
        }
    }
    if (index !== values.length) throw new Error('Invalid weighted vertex list');
}

function attachment(w, data, a) {
    const type = a.type;
    const count = type === 'mesh' ? a.uvs.length / 2 : a.vertexCount;
    const weighted = a.vertices && a.vertices.length !== 2 * count;
    const textured = type === 'mesh' || type === 'linkedmesh' || type === 'region';
    let flags = ordinal(['region', 'boundingbox', 'mesh', 'linkedmesh', 'path', 'point', 'clipping'], type);
    if (a.name) flags |= 8;
    // The upper four bits are specific to each attachment type.
    if (textured) {
        if (a.path) flags |= 16;
        if (a.color !== 'ffffffff') flags |= 32;
        if (a.sequence) flags |= 64;
        if (type === 'region' || weighted || a.timelines) flags |= 128;
    } else if (type === 'path') {
        flags |= (a.closed << 4) | (a.constantSpeed << 5) | (weighted << 6);
    } else if (weighted) flags |= 16;
    w.byte(flags);
    if (a.name) w.ref(a.name);
    if (textured) {
        if (a.path) w.ref(a.path);
        if (flags & 32) w.color(a.color);
        if (a.sequence) {
            for (const key of ['count', 'start', 'digits', 'setupIndex']) w.uint(a.sequence[key]);
        }
    }
    if (type === 'region') {
        floats(w, a, ['rotation', 'x', 'y', 'scaleX', 'scaleY', 'width', 'height']);
    } else if (type === 'point') {
        floats(w, a, ['rotation', 'x', 'y']);
    } else if (type === 'linkedmesh') {
        w.index(data.skins, a.skin);
        w.ref(a.parent);
    } else {
        if (type === 'clipping') w.index(data.slots, a.end);
        if (type === 'mesh') w.uint(a.hull);
        vertices(w, a.vertices, count, weighted);
        if (type === 'path') for (const length of a.lengths) w.float(length);
        if (type === 'mesh') {
            // Unlike 4.1, 4.2 derives the triangle count and uses varint indices.
            if (a.triangles.length !== (count * 2 - a.hull - 2) * 3) {
                throw new Error('Mesh topology cannot be represented in Spine 4.2 binary');
            }
            for (const uv of a.uvs) w.float(uv);
            for (const index of a.triangles) w.uint(index);
        }
    }
}

function skinAttachments(w, data, skin) {
    const slots = Object.entries(skin.attachments);
    w.uint(slots.length);
    for (const [slot, map] of slots) {
        w.index(data.slots, slot);
        const entries = Object.entries(map);
        w.uint(entries.length);
        for (const [key, value] of entries) {
            w.ref(key);
            attachment(w, data, value);
        }
    }
}

module.exports = function writeRig(w, data) {
    w.uint(data.bones.length);
    for (const bone of data.bones) {
        w.string(bone.name);
        if (bone.parent) w.index(data.bones, bone.parent);
        floats(w, bone, ['rotation', 'x', 'y', 'scaleX', 'scaleY', 'shearX', 'shearY', 'length']);
        w.uint(ordinal(['normal', 'onlyTranslation', 'noRotationOrReflection', 'noScale', 'noScaleOrReflection'], bone.inherit));
        w.bool(bone.skin);
    }
    w.uint(data.slots.length);
    for (const slot of data.slots) {
        w.string(slot.name);
        w.index(data.bones, slot.bone);
        w.color(slot.color);
        w.color(slot.dark ? '00' + slot.dark : 'ffffffff');
        w.ref(slot.attachment ?? null);
        w.uint(ordinal(['normal', 'additive', 'multiply', 'screen'], slot.blend));
    }
    constraints(w, data);
    const firstExtra = data.skins[0]?.name === 'default' ? 1 : 0;
    if (firstExtra) skinAttachments(w, data, data.skins[0]);
    else w.uint(0);
    w.uint(data.skins.length - firstExtra);
    for (const skin of data.skins.slice(firstExtra)) {
        w.string(skin.name);
        for (const key of ['bones', 'ik', 'transform', 'path']) indices(w, data[key], skin[key]);
        w.uint(0); // skin physics constraints
        skinAttachments(w, data, skin);
    }
    w.uint(data.eventNames.length);
    for (const name of data.eventNames) {
        const event = data.events[name];
        w.string(name);
        w.sint(event.int);
        w.float(event.float);
        w.string(event.string);
        w.string(event.audio ?? null);
        if (event.audio) floats(w, event, ['volume', 'balance']);
    }
};
