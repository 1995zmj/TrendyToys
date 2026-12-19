const { test } = require('node:test');
const assert = require('node:assert/strict');
const { existsSync, readFileSync } = require('node:fs');
const { join } = require('node:path');
const { stripTypeScriptTypes } = require('node:module');
const vm = require('node:vm');
const { compressUuid } = require('./prefab-builder');

const client = join(__dirname, '..');
const json = file => JSON.parse(readFileSync(join(client, file), 'utf8'));
const plugin = 'extensions/oops-plugin-framework/assets/';
const common = 'assets/bundle/game/common/prefab/';

function component(name, expression, context) {
    const source = readFileSync(join(client, 'assets/script/game/', name + '.ts'), 'utf8')
        .replace(/^(?:import .*;|@.*ccclass\(.*\)|const \{ ccclass \}.*)$/gm, '')
        .replace(/^export /gm, '');
    return vm.runInNewContext(stripTypeScriptTypes(source, { mode: 'transform' }) + '\n' + expression, context);
}

test('动态按钮复用 Oops 点击处理和音效，已有 Button 不重复挂载', () => {
    class Button { static Transition = { NONE: 0, SCALE: 3 }; static EventType = { CLICK: 'click' }; }
    class UIButton extends Button {}
    const sounds = [], owner = {}, click = () => {};
    const { bindButton: bind, prepareButton } = component('ui/GameButton', '({ bindButton, prepareButton })',
        { Button, UIButton, playEffect: name => sounds.push(name) });
    const node = {
        button: undefined, count: 0,
        getComponent(Type) { assert.equal(Type, Button); return this.button; },
        addComponent(Type) { this.count++; return this.button = new Type(); },
        on(...args) { assert.deepEqual(args, ['click', click, owner]); },
    };
    const control = bind(node, click, owner);
    assert.ok(control instanceof UIButton);
    assert.equal(control.transition, Button.Transition.SCALE);
    assert.equal(control.zoomScale, .95);
    control.playEffect();
    assert.deepEqual(sounds, ['click']);
    node.button = new Button();
    assert.equal(bind(node, click, owner, Button.Transition.NONE), node.button);
    assert.equal(node.button.transition, Button.Transition.NONE);
    assert.equal(node.count, 1);
    node.button = undefined;
    assert.equal(prepareButton(node, UIButton).constructor, UIButton);
});

test('旋屏时忽略过期安全区，原画模式跨方向保留，重复适配不累加坐标偏移', () => {
    const size = { width: 750, height: 1600 };
    const area = { width: 750, height: 1500, xMin: 0, yMin: 30, xMax: 750, yMax: 1530, center: { x: 375, y: 780 } };
    const { fitPage, setArtMode, originalPosition } = component('ui/ViewLayout',
        '({ fitPage, setArtMode, originalPosition })', {
            UITransform: class {}, view: { getVisibleSize: () => size }, DeviceUtil: { getSafeAreaRect: () => area },
        });
    const node = (children = {}) => ({
        getChildByName(name) { return children[name]; },
        getChildByPath(path) { return path.split('/').reduce((n, key) => n.getChildByName(key), this); },
        getComponent() { return this; },
        setPosition(x, y) { this.position = { x, y, clone: () => ({ x, y }) }; },
        setScale(scale) { this.scale = scale; },
        setContentSize(width, height) { Object.assign(this, { width, height }); },
    });
    const page = (width, height) => {
        const root = node({ HUD: node(), Background: node(), Restore: node() });
        root.setContentSize(width, height);
        return root;
    };
    const portrait = page(750, 1334), landscape = page(1920, 1080);
    const root = node({ portrait, landscape });
    const hud = portrait.getChildByName('HUD');
    hud.setPosition(10, 50);
    for (let i = 0; i < 3; i++) {
        const { dy } = fitPage(root);
        assert.equal(root.position.y, -20);
        assert.equal(dy, 83);
        hud.setPosition(10, originalPosition(hud).y + dy);
        assert.equal(hud.position.y, 133);
        assert.equal(portrait.getChildByName('Restore').position.y, 20);
        setArtMode(root, true);
        Object.assign(size, { width: 2400, height: 1080 });
        const { current, dx } = fitPage(root);
        assert.equal(current, 'landscape');
        assert.equal(dx, 240);
        assert.equal(portrait.active, false);
        assert.equal(landscape.active, true);
        assert.equal(landscape.getChildByName('Background').scale, 1.25);
        assert.equal(landscape.getChildByName('Restore').width, 2400);
        assert.equal(landscape.getChildByName('Restore').active, true);
        assert.equal(landscape.getChildByName('HUD').active, false);
        setArtMode(root, false);
        assert.equal(hud.active, true);
        assert.equal(portrait.getChildByName('Restore').active, false);
        Object.assign(size, { width: 750, height: 1600 });
    }
});

test('音效交给 Oops 播放，已预载的音效无需重载，失败和切包后不播放', async () => {
    const played = [], loaded = [], warnings = [];
    const clip = { isValid: true };
    const bundle = { getInfoWithPath: path => path !== 'audio/missing' };
    let current, cached;
    const res = {
        getBundle: () => current,
        get: () => cached,
        load: async (name, path) => { loaded.push([name, path]); return path === 'audio/coin' ? clip : null; },
    };
    const play = component('ui/GameAudio', 'playEffect', {
        AudioClip: class {}, console: { warn: (...args) => warnings.push(args) },
        oops: { res, audio: { playEffect: async value => played.push(value) } },
    });
    await play('click');
    current = bundle;
    await play('missing');
    cached = clip;
    await play('click');
    assert.deepEqual(loaded, []);
    cached = null;
    await play('coin');
    await play('win');
    const pending = play('coin');
    current = { ...bundle };
    await pending;
    assert.deepEqual(loaded, [['game', 'audio/coin'], ['game', 'audio/win'], ['game', 'audio/coin']]);
    assert.deepEqual(played, [clip, clip]);
    res.load = async () => { throw new Error('离线'); };
    await play('click');
    assert.equal(warnings.length, 1);
    assert.equal(played.length, 2);
});

test('短提示按需缓存，旧包、加载失败、切包、页面离开及过期请求不显示提示', async () => {
    const path = 'common/prefab/notify';
    const oops = {}, calls = [], warnings = [];
    const toast = component('ui/Toast', 'showToast', {
        oops, PromptResType: { Toast: path }, Prefab: class {}, console: { warn: (...args) => warnings.push(args) },
    });
    let cached, available = false, active = true, current = true;
    const shouldShow = () => active && current;
    const prefab = { isValid: true };
    let bundle = { getInfoWithPath: key => available && key === path };
    assert.equal(await toast('未初始化', shouldShow), false);
    oops.gui = { toast(text) { calls.push(text); } };
    oops.res = {
        defaultBundleName: 'resources', getBundle: () => bundle,
        get: key => key === path ? cached : null,
        load: async (name, key) => { calls.push([name, key]); return null; },
    };
    assert.equal(await toast('首包', shouldShow), false);
    oops.res.defaultBundleName = 'game';
    assert.equal(await toast('旧包', shouldShow), false);
    available = true;
    assert.equal(await toast('已失效', () => false), false);
    assert.deepEqual(calls, []);
    assert.equal(await toast('加载失败', shouldShow), false);
    oops.res.load = async () => { throw new Error('离线'); };
    assert.equal(await toast('加载异常', shouldShow), false);
    assert.equal(warnings.length, 1);
    oops.res.load = async () => prefab;
    const leaving = toast('已离开', shouldShow);
    active = false;
    assert.equal(await leaving, false);
    active = true;
    const stale = toast('已切换场景', shouldShow);
    current = false;
    assert.equal(await stale, false);
    current = true;
    const switching = toast('切换资源包', shouldShow);
    bundle = { ...bundle };
    assert.equal(await switching, false);
    oops.res.load = async () => { calls.push('首次加载'); return cached = prefab; };
    assert.equal(await toast('提示一', shouldShow), true);
    assert.equal(await toast('提示二', shouldShow), true);
    assert.deepEqual(calls, [['game', path], '首次加载', '提示一', '提示二']);
});

test('notify 预制体满足 Oops LayerNotify 的节点约定，提示文字与自动结束动画绑定有效', () => {
    const data = json(common + 'notify.prefab');
    const ref = item => data[item.__id__];
    const find = (node, type) => node._components.map(ref).find(c => c.__type__ === type);
    const root = ref(data[0].data);
    const item = ref(root._children[0]);
    const prompt = item._children.map(ref).find(n => n._name === 'prompt');
    // Oops 插件单独安装。CI 未安装时仍检查已知脚本标识。
    const script = (path, id) => {
        const file = plugin + path + '.ts.meta';
        return compressUuid(existsSync(join(client, file)) ? json(file).uuid : id);
    };
    const notify = find(prompt, script('core/gui/prompt/Notify', '01391329-e97d-469f-9e78-ae4cdabcde0a'));
    const label = ref(notify.lab_content);
    assert.equal(label.__type__, 'cc.Label');
    const language = find(ref(label.node), script('libs/gui/language/LanguageLabel', '110c8bc4-7793-443c-bfcd-f66786427697'));
    assert.equal(language._enabled, false);
    const animation = ref(notify.animation);
    assert.equal(animation, find(prompt, 'cc.Animation'));
    assert.equal(animation.playOnLoad, true);
    assert.equal(animation._defaultClip.__uuid__, json(common + 'notify-fade.anim.meta').uuid);
    const clip = json(common + 'notify-fade.anim');
    assert.equal(clip.wrapMode, 1);
    assert.ok(clip._duration > 0);
    const track = clip._tracks[0];
    const [component, property] = track._binding.path._paths;
    assert.ok(find(prompt, component.component));
    assert.equal(property, 'opacity');
    assert.equal(track._channel._curve._times.at(-1), clip._duration);
    assert.equal(track._channel._curve._values.at(-1).value, 0);
});

const settleAudio = () => new Promise(resolve => setImmediate(resolve));

test('抽奖音效跳过时只回收一次，晚到的停止操作不影响已被 Oops 复用的播放器', async () => {
    const played = [], returned = [];
    const clip = { isValid: true };
    let bundle = { getInfoWithPath: () => true };
    const res = { getBundle: () => bundle, get: () => clip };
    const effect = { aeid: 1 };
    const audio = {
        async playEffect(value, params) {
            played.push(value);
            effect.params = params;
            return effect;
        },
        putEffect(value) { returned.push(value); value.params = null; },
    };
    const play = component('ui/GameAudio', 'playWishSound', { AudioClip: class {}, oops: { res, audio } });
    const skip = play('wish-rise');
    skip(); // 缓存命中，Oops 已开始播放但尚未返回播放器。
    skip();
    await settleAudio();
    assert.deepEqual(returned, [effect]);

    const first = play('wish-bloom');
    await settleAudio();
    effect.params = null; // 自然播完已入池，下一次使用同一播放器和同一音频。
    const second = play('wish-bloom');
    await settleAudio();
    first();
    assert.equal(returned.length, 1);
    second();
    second();
    assert.deepEqual(played, [clip, clip, clip]);
    assert.deepEqual(returned, [effect, effect]);

    const switched = play('wish-bloom');
    bundle = { ...bundle };
    await settleAudio();
    assert.equal(returned.length, 3);
    switched();
    assert.equal(returned.length, 3);
});

test('抽奖音效加载中跳过或切包后保持静音，旧包仅在揭晓时回退到 win', async () => {
    let bundle = { getInfoWithPath: path => path === 'audio/win' };
    const played = [], loaded = [], warnings = [];
    const res = {
        getBundle: () => bundle, get: () => null,
        async load(name, path) {
            loaded.push([name, path]);
            if (path === 'audio/wish-bloom') throw new Error('离线');
            return { isValid: true, path };
        },
    };
    const audio = { async playEffect(clip) { played.push(clip.path); return null; } };
    const play = component('ui/GameAudio', 'playWishSound', {
        AudioClip: class {}, oops: { res, audio }, console: { warn: (...args) => warnings.push(args) },
    });
    play('wish-rise');
    play('wish-bloom');
    await settleAudio();
    assert.deepEqual(loaded, [['game', 'audio/win']]);
    assert.deepEqual(played, ['audio/win']);

    bundle = { getInfoWithPath: () => true };
    const skip = play('wish-rise');
    skip();
    await settleAudio();
    play('wish-bloom');
    bundle = { ...bundle };
    await settleAudio();
    assert.deepEqual(played, ['audio/win']);
    assert.equal(loaded.length, 3);

    play('wish-bloom');
    await settleAudio();
    assert.deepEqual(played, ['audio/win', 'audio/win']);
    assert.equal(warnings.length, 2);
});
