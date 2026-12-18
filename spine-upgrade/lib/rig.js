'use strict';

// Read a Spine 4.1 setup pose. Preserve the order of all indexed
// tables: skin, slot and event timelines still refer to the original indices.
const inheritance = ['normal', 'onlyTranslation', 'noRotationOrReflection', 'noScale', 'noScaleOrReflection'];
const blendModes = ['normal', 'additive', 'multiply', 'screen'];
const attachmentTypes = ['region', 'boundingbox', 'mesh', 'linkedmesh', 'path', 'point', 'clipping'];

function required(value, label) {
    if (value == null || value === '') throw new Error(`Missing ${label}`);
    return value;
}

function at(items, index) {
    if (index >= items.length) throw new Error(`Invalid index ${index} for table of length ${items.length}`);
    return items[index];
}

// Grow incrementally so a corrupt count cannot trigger a huge preallocation.
function list(count, read) {
    const items = [];
    for (let i = 0; i < count; i++) items.push(read());
    return items;
}

function fields(r, target, keys) {
    for (const key of keys) target[key] = r.float();
}

function readVertices(r, data, attachment, count) {
    const weighted = r.bool();
    const values = [];
    let pairs = 0;
    for (let i = 0; i < count; i++) {
        if (weighted) {
            const influences = r.uint();
            if (!influences || influences > data.bones.length) throw new Error(`Invalid weight count ${influences}`);
            values.push(influences);
            for (let j = 0; j < influences; j++) {
                const bone = r.uint();
                at(data.bones, bone);
                values.push(bone, r.float(), r.float(), r.float());
            }
            pairs += influences;
        } else {
            values.push(r.float(), r.float());
            pairs++;
        }
    }
    attachment.vertices = values;
    // A deform timeline offsets each weighted influence, not each mesh point.
    Object.defineProperty(attachment, 'deformLength', { value: pairs * 2 });
}

function readAttachment(r, data, nonessential) {
    const name = r.ref();
    const type = at(attachmentTypes, r.byte());
    const a = { type };
    if (name) a.name = name;
    if (type === 'mesh' || type === 'linkedmesh' || type === 'region') {
        const path = r.ref();
        if (path) a.path = path;
        if (type === 'region') fields(r, a, ['rotation', 'x', 'y', 'scaleX', 'scaleY', 'width', 'height']);
        a.color = r.color();
        if (type === 'mesh') {
            const count = r.uint();
            a.uvs = list(count * 2, () => r.float());
            a.triangles = list(r.uint(), () => r.short());
            if (a.triangles.length % 3 || a.triangles.some(index => index >= count)) {
                throw new Error('Invalid mesh triangle indices');
            }
            readVertices(r, data, a, count);
            a.hull = r.uint();
        } else if (type === 'linkedmesh') {
            a.skin = r.ref() || 'default';
            a.parent = required(r.ref(), 'linked mesh parent');
            a.timelines = r.bool();
        }
        if (r.bool()) a.sequence = { count: r.uint(), start: r.uint(), digits: r.uint(), setupIndex: r.uint() };
        if (nonessential && type !== 'region') {
            if (type === 'mesh') a.edges = list(r.uint(), () => r.short());
            fields(r, a, ['width', 'height']);
        }
    } else {
        if (type === 'point') {
            fields(r, a, ['rotation', 'x', 'y']);
        } else {
            if (type === 'clipping') a.end = at(data.slots, r.uint()).name;
            if (type === 'path') {
                a.closed = r.bool();
                a.constantSpeed = r.bool();
            }
            a.vertexCount = r.uint();
            readVertices(r, data, a, a.vertexCount);
            if (type === 'path') {
                if (a.vertexCount % 3) throw new Error('Invalid path vertex count');
                a.lengths = list(a.vertexCount / 3, () => r.float());
            }
        }
        if (nonessential) a.color = r.color();
    }
    return a;
}

function readSkins(r, data, nonessential) {
    const links = [];
    data.skins = [];
    function readSkin(skin, slots) {
        skin.attachments = Object.create(null);
        for (let i = 0; i < slots; i++) {
            const slot = at(data.slots, r.uint()).name;
            const attachments = skin.attachments[slot] = Object.create(null);
            for (let n = r.uint(); n > 0; n--) {
                const key = required(r.ref(), 'attachment key');
                const attachment = readAttachment(r, data, nonessential);
                if (attachment.type === 'linkedmesh') links.push({ slot, attachment });
                attachments[key] = attachment;
            }
        }
        data.skins.push(skin);
    }
    const defaultSlots = r.uint();
    if (defaultSlots) readSkin({ name: 'default' }, defaultSlots);
    for (let n = r.uint(); n > 0; n--) {
        const skin = { name: required(r.ref(), 'skin name') };
        for (const key of ['bones', 'ik', 'transform', 'path']) {
            const count = r.uint();
            if (count) skin[key] = list(count, () => at(data[key], r.uint()).name);
        }
        readSkin(skin, r.uint());
    }
    for (const { slot, attachment } of links) {
        const skin = data.skins.find(s => s.name === attachment.skin);
        const parent = skin?.attachments[slot]?.[attachment.parent];
        if (parent?.type !== 'mesh') throw new Error(`Missing or unsupported linked mesh parent ${attachment.parent}`);
        Object.defineProperty(attachment, 'deformLength', { value: parent.deformLength });
    }
}

module.exports = function readRig(r, data, nonessential) {
    const boneName = () => at(data.bones, r.uint()).name;
    data.bones = [];
    for (let n = r.uint(); n > 0; n--) {
        const bone = { name: required(r.string(), 'bone name') };
        if (data.bones.length) bone.parent = boneName();
        fields(r, bone, ['rotation', 'x', 'y', 'scaleX', 'scaleY', 'shearX', 'shearY', 'length']);
        bone.inherit = at(inheritance, r.uint());
        bone.skin = r.bool();
        if (nonessential) bone.color = r.color();
        data.bones.push(bone);
    }
    data.slots = list(r.uint(), () => {
        const slot = { name: required(r.string(), 'slot name'), bone: boneName(), color: r.color() };
        const dark = r.color();
        if (dark.toLowerCase() !== 'ffffffff') slot.dark = dark.slice(2);
        const attachment = r.ref();
        if (attachment) slot.attachment = attachment;
        slot.blend = at(blendModes, r.uint());
        return slot;
    });
    for (const type of ['ik', 'transform', 'path']) {
        data[type] = list(r.uint(), () => {
            const constraint = {
                name: required(r.string(), `${type} constraint name`), order: r.uint(), skin: r.bool(),
                bones: list(r.uint(), boneName), target: type === 'path' ? at(data.slots, r.uint()).name : boneName(),
            };
            if (type === 'ik') {
                fields(r, constraint, ['mix', 'softness']);
                constraint.bendPositive = r.byte() === 1;
                constraint.compress = r.bool();
                constraint.stretch = r.bool();
                constraint.uniform = r.bool();
            } else if (type === 'transform') {
                constraint.local = r.bool();
                constraint.relative = r.bool();
                fields(r, constraint, ['rotation', 'x', 'y', 'scaleX', 'scaleY', 'shearY',
                    'mixRotate', 'mixX', 'mixY', 'mixScaleX', 'mixScaleY', 'mixShearY']);
            } else {
                constraint.positionMode = at(['fixed', 'percent'], r.uint());
                constraint.spacingMode = at(['length', 'fixed', 'percent', 'proportional'], r.uint());
                constraint.rotateMode = at(['tangent', 'chain', 'chainScale'], r.uint());
                fields(r, constraint, ['rotation', 'position', 'spacing', 'mixRotate', 'mixX', 'mixY']);
            }
            return constraint;
        });
    }
    readSkins(r, data, nonessential);
    data.events = Object.create(null);
    // JS enumerates integer keys numerically, while event references use file order.
    const eventNames = [];
    Object.defineProperty(data, 'eventNames', { value: eventNames });
    for (let n = r.uint(); n > 0; n--) {
        const key = required(r.ref(), 'event name');
        const event = { int: r.sint(), float: r.float(), string: r.string() || '' };
        const audio = r.string();
        if (audio) {
            event.audio = audio;
            fields(r, event, ['volume', 'balance']);
        }
        data.events[key] = event;
        eventNames.push(key);
    }
};
