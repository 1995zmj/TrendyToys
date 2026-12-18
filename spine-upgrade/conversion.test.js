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

// Check all companion rigs, including variants with no gallery button yet.
function clientRigs() {
    const scenes = new Map();
    for (const skin of skins) {
        const dir = path.posix.dirname(skin.skeleton);
        for (const file of fs.readdirSync(path.join(clientRoot, dir))) {
            if (!/^cutscene_.*\.skel$/.test(file)) continue;
            const skeleton = path.posix.join(dir, file);
            scenes.set(skeleton, { skeleton, skin: 'default', cutscene: true });
        }
        if (skin.scene) {
            const scene = scenes.get(path.posix.join(dir, skin.scene + '.skel'));
            assert.ok(scene, skin.scene);
            scene.preview = skin.preview;
        }
    }
    return [...skins, ...scenes.values()];
}

function atlasPages(atlas) {
    return atlas.trim().split(/(?:\r?\n[ \t]*){2,}/).map(page => {
        const [name, ...lines] = page.split(/\r?\n/);
        const size = lines.find(line => line.startsWith('size:'))?.slice(5).split(',').map(Number);
        return { name, size };
    });
}

test('Creator enables Spine 4.2 and links each client skeleton to its atlas', () => {
    const readJson = filename => JSON.parse(fs.readFileSync(filename, 'utf8'));
    const { modules } = readJson(path.join(__dirname, '../client/settings/v2/packages/engine.json'));
    const config = modules.configs[modules.globalConfigKey];
    assert.equal(config.cache.spine._option, 'spine-4.2');
    assert.equal(config.cache['spine-4.2']._value, true);
    assert.deepEqual(config.includeModules.filter(name => name.startsWith('spine-')), ['spine-4.2']);
    assert.ok(skins.length);
    const uuids = new Map();
    function meta(file, importer) {
        const data = readJson(file + '.meta');
        assert.equal(data.importer, importer, file);
        assert.ok(data.uuid && data.imported, file);
        if (uuids.has(data.uuid)) assert.equal(uuids.get(data.uuid), file, 'Duplicate UUID ' + data.uuid);
        uuids.set(data.uuid, file);
        return data;
    }
    function sprite(image) {
        assert.ok(fs.statSync(image).size > 0, image);
        const { uuid, subMetas } = meta(image, 'image');
        assert.equal(subMetas.f9941?.uuid, uuid + '@f9941', image);
        assert.equal(subMetas.f9941.importer, 'sprite-frame', image);
    }
    for (const skin of clientRigs()) {
        const base = path.join(clientRoot, skin.skeleton.slice(0, -5));
        if (skin.avatar) sprite(path.join(clientRoot, skin.avatar));
        if (skin.cutscene && skin.preview?.background) sprite(path.join(path.dirname(base), skin.preview.background));
        const skeleton = meta(base + '.skel', 'spine-data');
        const atlas = meta(base + '.atlas', '*');
        assert.equal(skeleton.userData.atlasUuid, atlas.uuid, base);
        const reader = new Reader(fs.readFileSync(base + '.skel'));
        reader.take(8);
        assert.match(reader.string(), /^4\.2\.\d+$/, base);
        const pages = atlasPages(fs.readFileSync(base + '.atlas', 'utf8'));
        assert.equal(new Set(pages.map(p => p.name)).size, pages.length, base);
        for (const { name, size } of pages) {
            assert.match(name, /^[^\\/:]+\.png$/i, base);
            const image = path.join(path.dirname(base), name);
            const png = fs.readFileSync(image);
            assert.equal(png.toString('hex', 0, 8), '89504e470d0a1a0a', image);
            assert.deepEqual(size, [png.readUInt32BE(16), png.readUInt32BE(20)], image);
            const { uuid, subMetas } = meta(image, 'image');
            const texture = subMetas['6c48a'];
            assert.equal(texture?.importer, 'texture', image);
            assert.equal(texture.uuid, uuid + '@6c48a', image);
            assert.equal(texture.userData.imageUuidOrDatabaseUri, uuid, image);
        }
    }
});

// Optional integration test against an installed Creator engine. No npm modules.
const engine = process.env.COCOS_ENGINE;
// Only Node builds with native TS support can cross-check the game's timing profile.
const fleet = engine && process.features.typescript && require('../client/assets/script/game/FleetTimeline.ts').fleet;
test('Creator Spine 4.2 renders all gallery portraits and cutscene atlas pages', { skip: !engine }, async () => {
    const wasm = path.join(engine, 'native/external/emscripten/spine/4.2/spine.wasm');
    const source = fs.readFileSync(wasm + '.js').toString('base64');
    const factory = (await import('data:text/javascript;base64,' + source)).default;
    const runtime = await factory({ wasmBinary: fs.readFileSync(wasm) });
    const util = runtime.SpineWasmUtil;
    util.spineWasmInit();
    for (const skin of clientRigs()) {
        const base = path.join(clientRoot, skin.skeleton.slice(0, -5));
        render(runtime, fs.readFileSync(base + '.skel'), fs.readFileSync(base + '.atlas', 'utf8'), skin);
    }
    if (original) {
        const { binary, data } = convert(original);
        render(runtime, binary, fs.readFileSync(path.join(sample, 'char000396.atlas'), 'utf8'), null, data);
    }
});

function render(runtime, binary, atlas, skin, data) {
    const pages = atlasPages(atlas).map(page => page.name);
    const used = new Set();
    const util = runtime.SpineWasmUtil;
    const address = util.createStoreMemory(binary.length);
    runtime.HEAPU8.set(binary, address);
    const skel = util.createSpineSkeletonDataWithBinary(binary.length, atlas, pages, pages);
    util.freeStoreMemory();
    const animations = skel.getAnimations();
    if (data) {
        assert.equal(skel.version, '4.2.0');
        assert.equal(skel.getBones().size(), data.bones.length);
        assert.equal(skel.getSlots().size(), data.slots.length);
        assert.equal(animations.size(), 28);
    } else {
        assert.ok(skel.findSkin(skin.skin), skin.skeleton);
        if (!skin.cutscene) {
            assert.ok(skel.findAnimation(skin.idle), skin.skeleton + ' / ' + skin.idle);
            if (skin.motion) assert.ok(skel.findAnimation(skin.motion), skin.skeleton + ' / ' + skin.motion);
        } else if (skin.preview) {
            const clip = skel.findAnimation(skin.preview.clip);
            assert.ok(clip && clip.duration > 0, skin.skeleton + ' / ' + skin.preview.clip);
        } else if (fleet && path.basename(skin.skeleton) === 'cutscene_' + fleet.id + '.skel') {
            for (const [name, seconds] of Object.entries(fleet.clipSeconds)) {
                const clip = skel.findAnimation(name);
                assert.ok(clip && Math.abs(clip.duration - seconds) < 1e-5, name);
            }
        }
    }
    for (let i = 0; i < animations.size(); i++) {
        const { name, duration } = animations.get(i);
        if (data) assert.equal(name, data.animationNames[i]);
        const instance = new runtime.SkeletonInstance();
        try {
            instance.initSkeleton(skel);
            if (skin) instance.setSkin(skin.skin);
            instance.setAnimation(0, name, false);
            const steps = Math.max(1, Math.ceil(duration * 30));
            let visible = false;
            for (let step = 0; step <= steps; step++) {
                instance.updateAnimation(step ? duration / steps : 0);
                const draw = instance.updateRenderData();
                // Some effect layers only appear partway into the shot.
                if (skin?.cutscene && !visible && !draw.vCount && !draw.iCount) continue;
                assert.ok(draw.vCount && draw.iCount && draw.vPtr && draw.iPtr, name);
                visible = true;
                const textures = draw.getTextures();
                for (let j = 0; j < textures.size(); j++) used.add(textures.get(j));
                const indices = new Uint16Array(runtime.HEAPU8.buffer, draw.iPtr, draw.iCount);
                assert.ok(indices.every(index => index < draw.vCount), name);
                // Cocos V3F_T2F_C4B packs xyz, uv and four color bytes.
                const floats = new Float32Array(runtime.HEAPU8.buffer, draw.vPtr, draw.vCount * 6);
                for (let j = 0; j < floats.length; j++) {
                    if (j % 6 !== 5 && !Number.isFinite(floats[j])) assert.fail(name + ': invalid vertex');
                }
            }
            assert.ok(visible, skin?.skeleton + ' has no visible frames in ' + name);
        } finally {
            instance.destroy();
        }
    }
    assert.deepEqual(used, new Set(pages), skin?.skeleton);
}
