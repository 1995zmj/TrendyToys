const { test } = require('node:test');
const { EventEmitter } = require('node:events');
const assert = require('node:assert/strict');
const { existsSync, readFileSync } = require('node:fs');
const { join } = require('node:path');
const { stripTypeScriptTypes } = require('node:module');
const vm = require('node:vm');
const { compressUuid } = require('./prefab-builder');
const { componentAt, requireNode } = require('../assets/script/game/ui/ViewNodes.ts');

const client = join(__dirname, '..');
const json = file => JSON.parse(readFileSync(join(client, file), 'utf8'));
const plugin = 'extensions/oops-plugin-framework/assets/';
const common = 'assets/bundle/game/common/prefab/';

function component(name, expression, context) {
    const source = readFileSync(join(client, 'assets/script/game/', name + '.ts'), 'utf8')
        .replace(/^(?:import .*;|@.*ccclass\(.*\)|const \{ ccclass.*)$/gm, '')
        .replace(/@property(?:\(\[\w+\]\))? /g, '')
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

test('查找以传入根节点为准，缺少必需节点和组件时指出具体路径', () => {
    class Label {}
    const caption = new Label();
    const button = { getComponent: type => type === Label ? caption : null };
    const root = {
        name: 'login',
        getChildByName: name => name === 'Layout' ? button : null,
        getChildByPath: path => path === 'Layout/HUD/guest/Text' ? button : null,
    };
    assert.equal(requireNode(root, 'Layout'), button);
    assert.equal(componentAt(root, 'Layout/HUD/guest/Text', Label), caption);
    assert.throws(() => requireNode(root, 'Layout/HUD/guest'), /login\/Layout\/HUD\/guest/);
    assert.throws(() => componentAt(root, 'Layout/HUD/guest/Text', class Sprite {}), /login\/Layout\/HUD\/guest\/Text.*Sprite/);
});

// 直接反序列化首包的节点引用，运行真实的 View、AdaptiveLayout 和安全区适配。
function startupPage() {
    const data = json('assets/resources/ui/hotupdate/hotupdate.prefab');
    const ref = id => data[id.__id__];
    const size = { width: 750, height: 1434 };
    const UITransform = { name: 'cc.UITransform' }, Sprite = { name: 'cc.Sprite' };
    const AdaptiveLayout = component('ui/AdaptiveLayout', 'AdaptiveLayout', { Component: class {}, UITransform, Sprite });
    const config = data.find(c => c.changesJson);
    const adaptive = Object.assign(new AdaptiveLayout(), config, { targets: config.targets.map(ref) });
    for (const node of data.filter(item => item.__type__ === 'cc.Node')) {
        const components = node._components.map(ref);
        node.getComponent = type => type === AdaptiveLayout ? adaptive : components.find(c => c.__type__ === type.name);
        node.setScale = (x, y) => { node.scale = { x, y }; };
        node.setPosition = (x, y, z = 0) => { node.position = { x, y, z, clone: () => ({ x, y, z }) }; };
        node.setPosition(node._lpos.x, node._lpos.y);
        node.active = node._active;
        const sprite = node.getComponent(Sprite);
        if (sprite) sprite.spriteFrame = sprite._spriteFrame;
        const transform = node.getComponent(UITransform);
        transform.setContentSize = (width, height) => Object.assign(transform, { width, height });
        transform.setContentSize(transform._contentSize.width, transform._contentSize.height);
    }
    const raw = data.find(c => c.updateBtn);
    const ui = {};
    for (const name of Object.keys(require('./bindings/hotupdate.cjs').HotUpdateBinding)) {
        const item = ui[name] = ref(raw[name]);
        if (item.__type__ === 'cc.Label') item.node = ref(item.node);
    }
    class HotUpdateBinding {}
    class UIButton {}
    const page = component('../hotupdate/view/HotUpdateView', 'new HotUpdateView()', {
        Button: { EventType: { CLICK: 'click' } }, HotUpdateBinding, UIButton,
        oops: { config: { game: { version: 'test' } } },
        ...component('ui/ViewLayout', '({ fitPage, originalPosition })', {
            AdaptiveLayout, UITransform, view: { getVisibleSize: () => size },
            DeviceUtil: { getSafeAreaRect: () => ({ width: 0, height: 0 }) },
        }),
        BaseView: class {
            node = ref(data[0].data);
            requireBinding(type) { assert.equal(type, HotUpdateBinding); assert.ok(!this.ui); return ui; }
            onDestroy() {}
        },
        prepareButton(node, type) {
            assert.equal(type, UIButton);
            assert.ok(!node.events);
            const events = node.events = new EventEmitter();
            node.once = events.once.bind(events);
            node.off = events.off.bind(events);
        },
    });
    page.fit(); // 动态挂载时 onEnable 可能早于 onAdded。
    assert.equal(page.onAdded(), true);
    const rotate = portrait => {
        Object.assign(size, portrait ? { width: 750, height: 1434 } : { width: 2160, height: 1080 });
        page.fit();
    };
    return { page, ui, rotate };
}

test('首包共用进度条，旋屏时保持未知、零、下载中和完成状态', () => {
    const { page, ui, rotate } = startupPage();
    assert.equal(ui.version.string, 'Ver. test');
    assert.equal(ui.confirmDesc._enableWrapText, true);
    assert.equal(ui.retryDesc._enableWrapText, true);
    assert.equal(ui.percent._enableWrapText, false);
    assert.equal(ui.percent._overflow, 2);
    page.setText('检查', '保持网络连接');
    page.update(0.2);
    rotate(false);
    assert.equal(ui.percent.node.active, false);
    assert.equal(ui.fill.active, false);
    page.setProgress(0);
    assert.equal(ui.percent.node.active, true);
    assert.equal(ui.percent.string, '0%');
    page.setProgress(0.6, '下载中');
    page.update(0.1);
    const value = ui.percent.string;
    const fraction = ui.fill.scale.x;
    assert.ok(fraction > 0 && fraction < .6);
    for (const portrait of [true, false, false, true]) {
        rotate(portrait);
        assert.equal(ui.status.string, '下载中');
        assert.equal(ui.hint.string, '保持网络连接');
        assert.equal(ui.percent.string, value);
        assert.equal(ui.track.width, portrait ? 604 : 1432);
        assert.equal(ui.fill.position.x, (fraction - 1) * ui.track.width / 2);
        assert.equal(ui.pin.position.x, (fraction - .5) * ui.track.width);
        assert.equal(ui.promptShade.active, false);
    }
    page.setProgress(1, '完成');
    rotate(false);
    assert.equal(ui.hint.string, '');
    assert.equal(ui.percent.string, '100%');
    assert.equal(ui.fill.scale.x, 1);
});

test('旋屏时复用首包确认和重试按钮，横屏弹窗带遮罩，重置和销毁只移除监听', async () => {
    const { page, ui, rotate } = startupPage();
    const confirm = ui.updateBtn.events, retry = ui.retryBtn.events;
    const accepted = page.confirmUpdate({ size: 1572864 });
    for (const portrait of [false, true, false]) {
        rotate(portrait);
        assert.ok(ui.confirm.active && !ui.retry.active && !ui.download.active);
        assert.match(ui.confirmDesc.string, /1\.5 MB/);
        assert.equal(ui.promptShade.active, !portrait);
        assert.equal(confirm.listenerCount('click'), 1);
    }
    assert.ok(confirm.emit('click'));
    await accepted;
    assert.equal(confirm.emit('click'), false);
    page.setText('开始下载');
    assert.equal(ui.promptShade.active, false);
    page.setRetry('版本过低', 'package');
    const again = page.waitRetry();
    for (const portrait of [true, false]) {
        rotate(portrait);
        assert.ok(ui.retry.active && !ui.confirm.active && !ui.download.active);
        assert.equal(ui.retryTitle.string, '更新客户端');
        assert.equal(ui.retryText.string, '重新检查');
        assert.equal(ui.retryDesc.string, '版本过低');
        assert.equal(ui.promptShade.active, !portrait);
        assert.equal(retry.listenerCount('click'), 1);
    }
    assert.ok(retry.emit('click'));
    await again;
    let cancelled = false;
    page.confirmUpdate({}).then(() => { cancelled = true; });
    page.reset();
    assert.equal(confirm.emit('click'), false);
    page.setRetry('连接失败');
    page.waitRetry().then(() => { cancelled = true; });
    page.onDestroy();
    assert.equal(retry.emit('click'), false);
    await new Promise(resolve => setImmediate(resolve));
    assert.equal(cancelled, false);
});

test('旋屏时忽略过期安全区，原画模式跨方向保留，重复适配不累加坐标偏移', () => {
    const size = { width: 750, height: 1600 };
    const area = { width: 750, height: 1500, xMin: 0, yMin: 30, xMax: 750, yMax: 1530, center: { x: 375, y: 780 } };
    const { fitPage, setArtMode, originalPosition } = component('ui/ViewLayout',
        '({ fitPage, setArtMode, originalPosition })', {
            AdaptiveLayout: class {},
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
    const hud = node(), restore = node(), background = node();
    const layout = node({ HUD: hud, Background: background, Restore: restore });
    const root = node();
    const ui = { layout, hud, restore, background };
    layout.apply = portrait => {
        layout.setContentSize(portrait ? 750 : 1920, portrait ? 1334 : 1080);
    };
    hud.setPosition(10, 50);
    for (let i = 0; i < 3; i++) {
        const { dy, portrait } = fitPage(root, ui);
        assert.equal(portrait, true);
        assert.equal(root.position.y, -20);
        assert.equal(dy, 83);
        hud.setPosition(10, originalPosition(hud).y + dy);
        assert.equal(hud.position.y, 133);
        assert.equal(restore.position.y, 20);
        setArtMode(ui, true);
        Object.assign(size, { width: 2400, height: 1080 });
        const { dx, portrait: tall } = fitPage(root, ui);
        assert.equal(tall, false);
        assert.equal(dx, 240);
        assert.equal(background.scale, 1.25);
        assert.equal(restore.width, 2400);
        assert.equal(restore.active, true);
        assert.equal(hud.active, false);
        setArtMode(ui, false);
        assert.equal(hud.active, true);
        assert.equal(restore.active, false);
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
