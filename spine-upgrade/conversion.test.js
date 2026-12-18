'use strict';

const { test } = require('node:test');
const assert = require('node:assert/strict');
const fs = require('node:fs');
const os = require('node:os');
const path = require('node:path');
const { createHash } = require('node:crypto');
const { Reader } = require('./lib/reader');
const { Writer } = require('./lib/writer');
const { convert, convertFolder, sourceRoot, clientRoot } = require('./index');

const sample = path.join(sourceRoot, '000396');
const skins = require('../config/wish-characters.json').flatMap(c => c.skins);
const file = path.join(sample, 'char000396.skel');
const original = fs.existsSync(file) ? fs.readFileSync(file) : null;
const needsOriginal = { skip: original ? false : 'Local source-4.1/000396 sample not installed' };

test('round-trips signed offsets, UTF-8 and duplicate string table entries', () => {
    const w = new Writer([null, 'a', 'a', 'b']);
    for (const v of [-2147483648, -1, 0, 127, 2147483647]) w.sint(v);
    for (const v of [null, '', '表情']) w.string(v);
    w.ref('b');
    w.ref('c');
    const r = new Reader(w.result());
    for (const v of [-2147483648, -1, 0, 127, 2147483647]) assert.equal(r.sint(), v);
    for (const v of [null, '', '表情']) assert.equal(r.string(), v);
    assert.deepEqual([r.uint(), r.uint()], [3, 4]);
    assert.throws(() => r.byte(), /Unexpected end/);
});

test('rejects wrong versions and overlapping folders', () => {
    const header = Buffer.concat([Buffer.alloc(8), Buffer.from('\x064.2.0')]);
    assert.throws(() => convert(header), /Expected Spine 4.1/);
    assert.throws(() => convertFolder(sample, sample), /separate destination/);
    assert.throws(() => convertFolder(sample, path.join(sample, 'out')), /separate destination/);
});

test('converts 000396 without modifying inputs or replacing other files', needsOriginal, t => {
    const tmp = fs.mkdtempSync(path.join(os.tmpdir(), 'spine-test-'));
    t.after(() => fs.rmSync(tmp, { recursive: true, force: true }));
    const [info] = convertFolder(sample, tmp);
    assert.deepEqual([info.from, info.to, info.bones, info.slots, info.animations],
        ['4.1.11', '4.2.0', 341, 235, 28]);
    for (const name of ['char000396.atlas', 'char000396.png']) {
        assert.ok(fs.readFileSync(path.join(tmp, name)).equals(fs.readFileSync(path.join(sample, name))));
    }
    assert.equal(fs.readFileSync(info.output).toString('ascii', 9, 14), '4.2.0');
    assert.deepEqual(convertFolder(sample, tmp), [info]);
    fs.writeFileSync(info.output, 'keep');
    assert.throws(() => convertFolder(sample, tmp), /Refusing to replace/);
    assert.equal(fs.readFileSync(info.output, 'utf8'), 'keep');
    assert.ok(original.equals(fs.readFileSync(file)));
    assert.throws(() => convert(original.subarray(0, -1)), /Unexpected end/);
    assert.throws(() => convert(Buffer.concat([original, Buffer.alloc(1)])), /trailing data/);
});

// Keep the regression baseline from f9c5ace independent of the current client roster.
test('converted 000396 matches the reference skeleton, atlas and PNG', needsOriginal, () => {
    const hash = bytes => createHash('sha256').update(bytes).digest('hex');
    const { binary } = convert(original);
    assert.equal(hash(binary), 'adf96eacae26166e5ba3bd0d17f768e3873a4006d10862571f00817a467b3461');
    assert.equal(hash(fs.readFileSync(path.join(sample, 'char000396.atlas'))), 'a7196b1d05421b6a126751fc48b0d25cb4f09a5207a2885ecd08a7c5fac8bc55');
    assert.equal(hash(fs.readFileSync(path.join(sample, 'char000396.png'))), 'ca48237e4a055d8c3eaea2694f04bdda4995897339014aa0bd86d5feb07b8d01');
});

test('Creator enables Spine 4.2 and links each client skeleton to its atlas', () => {
    const readJson = filename => JSON.parse(fs.readFileSync(filename, 'utf8'));
    const { modules } = readJson(path.join(__dirname, '../client/settings/v2/packages/engine.json'));
    const config = modules.configs[modules.globalConfigKey];
    assert.equal(config.cache.spine._option, 'spine-4.2');
    assert.equal(config.cache['spine-4.2']._value, true);
    assert.deepEqual(config.includeModules.filter(name => name.startsWith('spine-')), ['spine-4.2']);
    assert.ok(skins.length);
    for (const skin of skins) {
        const base = path.join(clientRoot, skin.skeleton.slice(0, -5));
        const skeleton = readJson(base + '.skel.meta');
        const atlas = readJson(base + '.atlas.meta');
        assert.equal(skeleton.importer, 'spine-data');
        assert.equal(skeleton.userData.atlasUuid, atlas.uuid);
        const reader = new Reader(fs.readFileSync(base + '.skel'));
        reader.take(8);
        assert.match(reader.string(), /^4\.2\.\d+$/);
        assert.equal(fs.readFileSync(base + '.atlas', 'utf8').split(/\r?\n/)[0], path.basename(base) + '.png');
        assert.ok(fs.statSync(base + '.png').size > 0);
    }
});

// Optional integration test against an installed Creator engine. No npm modules.
const engine = process.env.COCOS_ENGINE;
test('Creator Spine 4.2 renders all configured skin animations', { skip: !engine }, async () => {
    const wasm = path.join(engine, 'native/external/emscripten/spine/4.2/spine.wasm');
    const source = fs.readFileSync(wasm + '.js').toString('base64');
    const factory = (await import('data:text/javascript;base64,' + source)).default;
    const runtime = await factory({ wasmBinary: fs.readFileSync(wasm) });
    const util = runtime.SpineWasmUtil;
    util.spineWasmInit();
    for (const skin of skins) {
        const base = path.join(clientRoot, skin.skeleton.slice(0, -5));
        render(runtime, fs.readFileSync(base + '.skel'), fs.readFileSync(base + '.atlas', 'utf8'),
            path.basename(base) + '.png', skin);
    }
    if (original) {
        const { binary, data } = convert(original);
        render(runtime, binary, fs.readFileSync(path.join(sample, 'char000396.atlas'), 'utf8'), 'char000396.png', null, data);
    }
});

function render(runtime, binary, atlas, page, skin, data) {
    const util = runtime.SpineWasmUtil;
    const address = util.createStoreMemory(binary.length);
    runtime.HEAPU8.set(binary, address);
    const skel = util.createSpineSkeletonDataWithBinary(binary.length, atlas, [page], ['sample']);
    util.freeStoreMemory();
    const animations = skel.getAnimations();
    if (data) {
        assert.equal(skel.version, '4.2.0');
        assert.equal(skel.getBones().size(), data.bones.length);
        assert.equal(skel.getSlots().size(), data.slots.length);
        assert.equal(animations.size(), 28);
    } else {
        assert.ok(skel.findSkin(skin.skin), page);
        assert.ok(skel.findAnimation(skin.idle), page);
        if (skin.motion) assert.ok(skel.findAnimation(skin.motion), page);
    }
    for (let i = 0; i < animations.size(); i++) {
        const { name, duration } = animations.get(i);
        if (data) assert.equal(name, data.animationNames[i]);
        const instance = new runtime.SkeletonInstance();
        try {
            instance.initSkeleton(skel);
            instance.setAnimation(0, name, false);
            const steps = Math.max(1, Math.ceil(duration * 30));
            for (let step = 0; step <= steps; step++) {
                instance.updateAnimation(step ? duration / steps : 0);
                const draw = instance.updateRenderData();
                assert.ok(draw.vCount && draw.iCount && draw.vPtr && draw.iPtr, name);
                const indices = new Uint16Array(runtime.HEAPU8.buffer, draw.iPtr, draw.iCount);
                assert.ok(indices.every(index => index < draw.vCount), name);
                // Cocos V3F_T2F_C4B packs xyz, uv and four color bytes.
                const floats = new Float32Array(runtime.HEAPU8.buffer, draw.vPtr, draw.vCount * 6);
                for (let j = 0; j < floats.length; j++) {
                    if (j % 6 !== 5 && !Number.isFinite(floats[j])) assert.fail(name + ': invalid vertex');
                }
            }
        } finally {
            instance.destroy();
        }
    }
}
