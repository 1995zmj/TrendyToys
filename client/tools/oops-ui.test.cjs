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
    const bind = component('ui/GameButton', 'bindButton', { Button, UIButton, playEffect: name => sounds.push(name) });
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

test('短提示按需缓存，旧包、加载失败、未初始化及页面离开均不调用框架提示', async () => {
    const path = 'common/prefab/notify';
    const oops = {};
    class GameComponent { node = { activeInHierarchy: true }; }
    const page = component('view/IslandPage', 'new IslandPage()', {
        oops, GameComponent, PromptResType: { Toast: path }, Prefab: class {}, isValid: () => true,
    });
    assert.equal(await page.message('未初始化'), false);
    const calls = [];
    let cached, available = false;
    const bundle = { getInfoWithPath: key => available && key === path, get: () => cached };
    oops.gui = { toast(text) { calls.push(text); } };
    oops.res = {
        defaultBundleName: 'resources', getBundle: () => bundle,
        load: async (name, key) => { calls.push([name, key]); return null; },
    };
    assert.equal(await page.message('首包'), false);
    oops.res.defaultBundleName = 'game';
    assert.equal(await page.message('旧包'), false);
    assert.deepEqual(calls, []);
    available = true;
    assert.equal(await page.message('加载失败'), false);
    oops.res.load = async () => { page.node.activeInHierarchy = false; return {}; };
    assert.equal(await page.message('已离开'), false);
    page.node.activeInHierarchy = true;
    let current = true;
    oops.res.load = async () => { current = false; return {}; };
    assert.equal(await page.message('已切换场景', () => current), false);
    oops.res.load = async () => { calls.push('首次加载'); return cached = {}; };
    assert.equal(await page.message('提示一'), true);
    assert.equal(await page.message('提示二'), true);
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
