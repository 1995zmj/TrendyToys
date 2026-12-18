'use strict';

// Timeline names in binary tag order. Cocos 4.2 expects lower-case axis suffixes.
const boneTypes = ['rotate', 'translate', 'translatex', 'translatey', 'scale',
    'scalex', 'scaley', 'shear', 'shearx', 'sheary'];
const slotTypes = ['attachment', 'rgba', 'rgb', 'rgba2', 'rgb2', 'alpha'];
const pathTypes = ['position', 'spacing', 'mix'];
const modes = ['hold', 'once', 'loop', 'pingpong', 'onceReverse', 'loopReverse', 'pingpongReverse'];

function lookup(items, index, kind) {
    if (items?.[index] == null) throw new Error(`Unknown ${kind} index ${index}`);
    return items[index];
}

function put(map, key, value) {
    if (!key || Object.hasOwn(map, key)) throw new Error(`Missing or duplicate animation key: ${key}`);
    map[key] = value;
}

function list(count, read) {
    const items = [];
    for (let i = 0; i < count; i++) items.push(read());
    return items;
}

// In 4.1 binary the curve follows the next frame's interpolated values but
// precedes its discrete fields. In JSON it belongs to the previous frame.
// The control points are already absolute (time, value) pairs per channel.
function curved(r, channels, readValues, readExtra) {
    const count = r.uint();
    let beziers = r.uint();
    const frames = [];
    if (!count) throw new Error('Empty curve timeline');
    for (let i = 0; i < count; i++) {
        const frame = { time: r.float(), ...readValues?.(r) };
        if (i > 0) {
            const previous = frames[i - 1];
            const curve = r.byte();
            if (curve === 1) previous.curve = 'stepped';
            else if (curve === 2) {
                previous.curve = list(channels * 4, () => r.float());
                beziers -= channels;
            } else if (curve !== 0) throw new Error(`Unknown curve type ${curve}`);
        }
        if (readExtra) readExtra(frame, r);
        frames.push(frame);
    }
    if (beziers !== 0) throw new Error('Unexpected Bezier count');
    return frames;
}

function scalar(r) { return { value: r.float() }; }
function pair(r) { return { x: r.float(), y: r.float() }; }
function mix(r) { return { mixRotate: r.float(), mixX: r.float(), mixY: r.float() }; }

function readChannel(r, type) {
    switch (type) {
        case 'attachment': return list(r.uint(), () => ({ time: r.float(), name: r.ref() }));
        case 'rgba': return curved(r, 4, () => ({ color: r.color(4) }));
        case 'rgb': return curved(r, 3, () => ({ color: r.color(3) }));
        case 'rgba2': return curved(r, 7, () => ({ light: r.color(4), dark: r.color(3) }));
        case 'rgb2': return curved(r, 6, () => ({ light: r.color(3), dark: r.color(3) }));
        case 'alpha': return curved(r, 1, () => ({ value: r.byte() / 255 }));
        case 'translate':
        case 'scale':
        case 'shear': return curved(r, 2, pair);
        case 'mix': return curved(r, 3, mix);
        case 'transform': return curved(r, 6, () => ({
            ...mix(r), mixScaleX: r.float(), mixScaleY: r.float(), mixShearY: r.float(),
        }));
        case 'ik': return curved(r, 2, () => ({ mix: r.float(), softness: r.float() }), frame => {
            frame.bendPositive = r.byte() === 1;
            frame.compress = r.bool();
            frame.stretch = r.bool();
        });
        default: return curved(r, 1, scalar);
    }
}

function readAttachment(r, attachment, tracks) {
    const type = r.byte();
    if (type === 1) {
        put(tracks, 'sequence', list(r.uint(), () => {
            const time = r.float();
            const packed = r.int();
            return { time, mode: lookup(modes, packed & 15, 'sequence mode'), index: packed >> 4, delay: r.float() };
        }));
        return;
    }
    if (type !== 0) throw new Error(`Unknown attachment timeline type ${type}`);
    if (!Number.isInteger(attachment.deformLength)) throw new Error('Invalid deform attachment');
    put(tracks, 'deform', curved(r, 1, null, frame => {
        const count = r.uint();
        if (!count) return;
        frame.offset = r.uint();
        if (frame.offset + count > attachment.deformLength) throw new Error('Deform frame exceeds attachment size');
        // Keep the sparse offsets. The reader adds setup coordinates for unweighted meshes.
        frame.vertices = list(count, () => r.float());
    }));
}

function drawOrder(r, slots) {
    const time = r.float();
    let last = -1;
    const occupied = new Set();
    const offsets = list(r.uint(), () => {
        const index = r.uint();
        const slot = lookup(slots, index, 'draw order slot').name;
        const offset = r.uint() | 0; // Signed bit pattern, not zigzag encoded.
        const target = index + offset;
        if (index <= last || target < 0 || target >= slots.length || occupied.has(target)) {
            throw new Error(`Invalid draw order for ${slot}`);
        }
        last = index;
        occupied.add(target);
        return { slot, offset };
    });
    return { time, offsets };
}

function eventFrame(r, data) {
    const time = r.float();
    const name = lookup(data.eventNames, r.uint(), 'event');
    const frame = { time, name, int: r.sint(), float: r.float() };
    if (r.bool()) frame.string = r.string() ?? '';
    if (data.events[name].audio) {
        frame.volume = r.float();
        frame.balance = r.float();
    }
    return frame;
}

function readAnimation(r, data) {
    const animation = Object.create(null);
    const start = r.offset;
    const offsets = {};
    let remaining = r.uint();
    for (const [key, types] of [['slots', slotTypes], ['bones', boneTypes], ['ik'], ['transform'], ['path', pathTypes]]) {
        offsets[key] = r.offset;
        const count = r.uint();
        if (!count) continue;
        const tracks = animation[key] = Object.create(null);
        for (let i = 0; i < count; i++) {
            const name = lookup(data[key], r.uint(), key).name;
            if (!types) {
                put(tracks, name, readChannel(r, key));
                remaining--;
                continue;
            }
            const channels = Object.create(null);
            put(tracks, name, channels);
            for (let n = r.uint(); n > 0; n--) {
                const type = lookup(types, r.byte(), key + ' timeline');
                put(channels, type, readChannel(r, type));
                remaining--;
            }
        }
    }

    const attachmentStart = r.offset;
    for (let n = r.uint(); n > 0; n--) {
        const skin = lookup(data.skins, r.uint(), 'skin');
        const tracks = Object.create(null);
        put(animation.attachments ??= Object.create(null), skin.name, tracks);
        for (let m = r.uint(); m > 0; m--) {
            const slot = lookup(data.slots, r.uint(), 'slot').name;
            const channels = Object.create(null);
            put(tracks, slot, channels);
            for (let k = r.uint(); k > 0; k--) {
                const name = r.ref();
                if (!name) throw new Error('Missing attachment name');
                const attachment = lookup(skin.attachments[slot], name, 'attachment');
                readAttachment(r, attachment, channels[name] ??= Object.create(null));
                remaining--;
            }
        }
    }
    const orderCount = r.uint();
    if (orderCount) {
        animation.drawOrder = list(orderCount, () => drawOrder(r, data.slots));
        remaining--;
    }
    const eventStart = r.offset;
    const eventCount = r.uint();
    if (eventCount) {
        animation.events = list(eventCount, () => eventFrame(r, data));
        remaining--;
    }
    if (remaining !== 0) throw new Error(`Timeline count mismatch (${remaining} left)`);
    // Validated 4.1 sections with an unchanged layout in 4.2. They include
    // indices into the original string table, so the writer retains that table.
    Object.defineProperty(animation, 'binary', { value: {
        countSlotsBones: r.buffer.subarray(start, offsets.ik),
        transformPath: r.buffer.subarray(offsets.transform, attachmentStart),
        attachmentsDrawOrder: r.buffer.subarray(attachmentStart, eventStart),
    } });
    return animation;
}

module.exports = function readAnimations(r, data) {
    const animations = Object.create(null);
    const names = [];
    Object.defineProperty(data, 'animationNames', { value: names });
    for (let n = r.uint(); n > 0; n--) {
        const name = r.string();
        try {
            put(animations, name, readAnimation(r, data));
            names.push(name);
        } catch (error) {
            throw new Error(`Animation ${name} at byte ${r.offset}: ${error.message}`, { cause: error });
        }
    }
    return animations;
};
