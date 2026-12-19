import { _decorator, Asset, BlockInputEvents, Button, instantiate, JsonAsset, Label, Node, Prefab, sp, Sprite, SpriteFrame, sys, UITransform, view } from 'cc';
import { oops } from '../../../../extensions/oops-plugin-framework/assets/core/Oops';
import { WishReward, WishSkin, wishCost, WishState } from '../WishState';
import { CommonDialog } from '../ui/CommonDialog';
import { hex } from '../ui/UiKit';
import { WishStageAsset } from '../ui/UIConfig';
import { layouts, MoontidePage } from './MoontidePage';
import { RailSpec, WishRail } from './WishRail';
import { WishPortrait } from './WishPortrait';
import { WishTimelineScene } from './WishTimelineScene';
import { PortraitScene } from './PortraitScene';
import { WishAssets, WishCatalog } from './WishAssets';

const { ccclass, property } = _decorator;
export type WishPage = 'gacha' | 'book';

interface WishSession {
    trial: { gem: number };
    guest: boolean;
    modal: typeof CommonDialog;
    leave: () => void;
}

interface RewardGroup extends WishReward {
    count: number;
}

/** 人物用于浏览，只有皮肤参与抽取和收藏。横竖屏及结算共用一个实时骨骼。 */
@ccclass('WishStage')
export class WishStage extends MoontidePage {
    // 只引用轻量目录，骨骼、头像和背景均按需加载。
    @property(JsonAsset) private catalog: JsonAsset | null = null;
    @property private railsJson = '';

    private session!: WishSession;
    private state!: WishState;
    private actor!: sp.Skeleton;
    private portrait!: WishPortrait;
    private scene?: WishTimelineScene | PortraitScene;
    private loadingScene?: WishReward;
    private assets!: WishAssets;
    private readonly rails = new Map<string, WishRail>();
    private pool: WishReward[] = [];
    private page: WishPage = 'gacha';
    private viewing = false;
    private focus!: WishReward;
    private selected = 0;
    private rewards: RewardGroup[] = [];
    private rewardIndex = 0;
    private get showingResult(): boolean { return this.rewards.length > 0; }

    static async load(): Promise<Prefab> {
        const prefab = await oops.res.load(WishStageAsset.bundle, WishStageAsset.prefab, Prefab);
        if (!prefab) throw new Error('无法加载星海列车');
        return prefab;
    }

    static attach(parent: Node, prefab: Prefab, session: WishSession): WishStage {
        const node = instantiate(prefab);
        node.active = false;
        parent.addChild(node);
        try {
            const stage = node.getComponent(WishStage);
            if (!stage) throw new Error('祈愿预制体缺少人物配置');
            stage.bind(session);
            return stage;
        } catch (error) {
            node.destroy();
            throw error;
        }
    }

    private bind(session: WishSession): void {
        this.session = session;
        const catalog = this.catalog?.json as WishCatalog;
        if (!catalog?.uuids) throw new Error('缺少图鉴资源目录，请重新导出图鉴');
        this.assets = new WishAssets(catalog.uuids);
        this.state = new WishState(session.trial, catalog.characters);
        this.actor = this.part('Actor').getComponent(sp.Skeleton)!;
        this.portrait = new WishPortrait(this.actor, this.label('Loading'), this.assets);
        this.pool = this.state.rates;
        const spec: { avatar: RailSpec; outfit: RailSpec } = JSON.parse(this.railsJson);
        this.node.addComponent(BlockInputEvents);
        this.button('Interact', () => this.portrait.play()).transition = Button.Transition.NONE;
        for (const dir of layouts) {
            const hud = dir + '/HUD/';
            const book = hud + 'book/';
            this.button(hud + 'back', session.leave);
            this.button(hud + 'eye', () => this.showArt(true));
            this.button(dir + '/Restore', () => this.showArt(false)).transition = Button.Transition.NONE;
            this.button(hud + 'gacha/book', () => this.show('book'));
            this.button(hud + 'gacha/rates', () => this.showRates());
            for (const count of [1, 10] as const) {
                const path = hud + 'gacha/' + (count === 1 ? 'single' : 'ten');
                this.label(path + '/cost').string = (count * wishCost).toLocaleString('en-US');
                this.button(path, () => this.draw(count));
            }
            this.button(book + 'gacha', () => this.show('gacha'));
            this.button(book + 'action', () => this.portrait.play());
            this.button(book + 'scene', () => void this.openScene());
            const gacha = hud + 'gacha/';
            this.rails.set(gacha, new WishRail(this.part(gacha + 'outfit'), this.part(hud + 'gacha'),
                spec.outfit, i => this.select(this.pool[i]), this.assets));
            this.rails.set(book + 'avatar', new WishRail(this.part(book + 'avatar'), this.part(hud + 'book'),
                spec.avatar, i => this.browse(i), this.assets));
            this.rails.set(book, new WishRail(this.part(book + 'outfit'), this.part(book + 'skin'), spec.outfit, i => {
                const character = this.state.characters[this.selected];
                this.select({ character, skin: character.skins[i] });
            }, this.assets));
            for (const [key, delta] of [['prev', -1], ['next', 1]] as const) {
                this.button(dir + '/Results/reward/' + key, () => this.result(this.rewardIndex + delta));
            }
            this.button(dir + '/Results/done', () => this.show('gacha'));
            this.button(dir + '/Results/book', () => {
                const { character, skin } = this.focus;
                this.state.selectSkin(character.id, skin.id);
                this.selected = this.state.characters.indexOf(character);
                this.show('book');
            });
        }
    }

    private showRates(start = 0): void {
        const rates = this.state.rates;
        const rows = rates.slice(start, start + 3).map(({ character, skin, percent }) =>
            character.name + ' · ' + skin.name + '   ' + percent);
        const next = start + 3 < rates.length ? start + 3 : 0;
        const title = '皮肤概率' + (rates.length > 3 ? '   ' + (1 + start / 3) + ' / ' + Math.ceil(rates.length / 3) : '');
        if (rates.length === 1) rows.push('重复获得会累计持有数量', '游客试玩，退出登录后重置');
        this.session.modal.show(title, rows.join('\n'), rates.length > 3
            ? [[next ? '下一页' : '第一页', () => this.showRates(next)], ['关闭']] : [['确定']]);
    }

    show(page: WishPage): void {
        if (page !== this.page) this.rails.forEach(rail => rail.clear());
        this.page = page;
        this.viewing = false;
        this.rewards = [];
        const { guest, trial } = this.session;
        for (const layout of layouts) {
            const hud = layout + '/HUD/';
            this.part(hud + 'gacha').active = page === 'gacha';
            this.part(hud + 'book').active = page === 'book';
            this.label(hud + 'back/caption').string = page === 'book' ? '图鉴' : '祈愿';
            this.label(hud + 'gem/value').string = guest ? trial.gem.toLocaleString('en-US') : '—';
        }
        this.node.active = true;
        this.browse(this.selected);
    }

    private browse(index: number): void {
        const { characters } = this.state;
        const character = characters[index];
        if (!character) return;
        this.selected = index;
        const skin = this.state.skinFor(character.id);
        if (this.page === 'gacha') {
            const featured = this.pool.find(entry => entry.skin === skin)
                ?? this.pool.find(entry => entry.character === character) ?? this.pool[0];
            this.selected = characters.indexOf(featured.character);
            const current = this.pool.indexOf(featured);
            for (const layout of layouts) {
                const base = layout + '/HUD/gacha/';
                this.rails.get(base)!.render(this.pool.length, current, i => this.card(this.pool[i].skin));
                this.label(base + 'heading/subtitle').string = '皮肤预览    ' + (current + 1) + ' / ' + this.pool.length;
                this.label(base + 'bonus').string = '从本期 ' + this.pool.length + ' 套皮肤中随机获得';
                this.label(base + 'featured/name').string = featured.character.name;
                this.label(base + 'featured/title').string = featured.skin.name;
                this.label(base + 'featured/story').string = 'NO. ' + featured.character.id.slice(4) + '   /   皮肤 ' + featured.skin.id;
                this.tint(base, featured.skin.color, ['featured/title', 'featured/star', 'ten/plate']);
            }
            this.display(featured);
            return;
        }
        const { guest } = this.session;
        const { skins } = character;
        const owned = this.state.owned(character.id, skin.id);
        const progress = guest ? '皮肤   ' + this.state.collected + ' / ' + this.pool.length : '皮肤预览';
        const current = skins.indexOf(skin);
        for (const dir of layouts) {
            const base = dir + '/HUD/book/';
            this.rails.get(base + 'avatar')!.render(characters.length, index, i => ({
                image: characters[i].avatar, code: characters[i].id.slice(4), color: this.state.skinFor(characters[i].id).color,
            }));
            this.rails.get(base)!.render(skins.length, current, i => this.card(skins[i]));
            this.label(base + 'heading/progress').string = progress;
            this.label(base + 'profile/name').string = character.name;
            this.label(base + 'profile/title').string = character.title;
            this.label(base + 'profile/story').string = character.story;
            this.label(base + 'profile/count').string = !guest || !skin.weight ? '仅展示' : owned ? '持有 ' + owned : '未获得';
            this.label(base + 'skin/label').string = skin.name;
            this.label(base + 'skin/index').string = '皮肤 ' + skin.id + '    ·    ' + (current + 1) + ' / ' + skins.length;
            this.part(base + 'action').active = !!skin.motion;
            this.part(base + 'scene').active = !!skin.scene;
            this.label(base + 'scene/text').string = '场景';
            if (dir === 'landscape') {
                const action = this.part(base + 'action');
                const pos = this.originalPosition(action);
                action.setPosition(pos.x - (skin.scene ? 86 : 0), pos.y);
            }
            this.tint(base, skin.color, ['profile/star', 'profile/title', 'skin/label', 'skin/mark', 'gacha/plate']);
        }
        this.display({ character, skin });
    }

    private select(reward: WishReward): void {
        this.state.selectSkin(reward.character.id, reward.skin.id);
        this.browse(this.state.characters.indexOf(reward.character));
    }

    private card(skin: WishSkin) {
        return { image: skin.avatar, code: skin.id, color: skin.color };
    }

    private tint(base: string, color: string, paths: string[]): void {
        for (const path of paths) {
            const node = this.part(base + path);
            const renderer = node.getComponent(Sprite) ?? node.getComponent(Label)!;
            renderer.color = hex(color);
        }
    }

    private display(reward: WishReward): void {
        this.focus = reward;
        this.fit();
        void this.portrait.show(reward, this.showingResult);
    }

    private async openScene(): Promise<void> {
        const focus = this.focus;
        const name = focus.skin.scene;
        if (!name || this.scene || this.loadingScene === focus) return;
        this.loadingScene = focus;
        for (const dir of layouts) this.label(dir + '/HUD/book/scene/text').string = '加载中…';
        const current = () => this.isValid && this.node.activeInHierarchy && this.focus === focus && !this.viewing;
        const shot = focus.skin.preview;
        const dir = focus.character.id + focus.skin.id + '/';
        const held: Asset[] = [];
        const release = () => held.splice(0).forEach(asset => asset.decRef());
        let node: Node | undefined;
        try {
            const prefab: Prefab = shot
                ? await oops.res.load(WishStageAsset.bundle, WishStageAsset.preview, Prefab)
                : await this.assets.acquire(dir + name + '.prefab', Prefab);
            if (!prefab) throw new Error('缺少场景 ' + name);
            // acquire 已持有一份引用，共用模板通过资源管理器加载后单独持有。
            if (shot) prefab.addRef();
            held.push(prefab);
            if (!current()) return;
            // 两个请求一起完成再处理错误，避免一个失败时另一个成功的引用无人释放。
            let failure: Error | undefined;
            const acquire = async <T extends Asset>(file: string, type: new () => T) => {
                try {
                    const asset = await this.assets.acquire(file, type);
                    held.push(asset);
                    return asset;
                } catch (error) {
                    failure = error as Error;
                    return undefined;
                }
            };
            const [data, background] = await Promise.all([
                shot ? acquire(dir + name + '.skel', sp.SkeletonData) : undefined,
                shot?.background ? acquire(dir + shot.background, SpriteFrame) : undefined,
            ]);
            if (failure) throw failure;
            if (!current()) return;
            node = instantiate(prefab);
            node.name = name;
            node.once(Node.EventType.NODE_DESTROYED, release);
            this.node.addChild(node);
            const scene = shot ? node.getComponent(PortraitScene) : node.getComponent(WishTimelineScene);
            if (!scene) throw new Error('场景缺少播放组件 ' + name);
            const close = () => {
                this.scene = undefined;
                this.actor.paused = false;
                scene.node.destroy();
            };
            if (scene instanceof PortraitScene) scene.open(close, shot!, data!, background);
            else scene.open(close);
            this.scene = scene;
            this.fit();
            this.actor.paused = true;
        } catch (error) {
            if (node && this.scene?.node === node) this.scene = undefined;
            node?.destroy();
            if (current()) {
                console.warn('[WishStage]', error);
                this.message('场景加载失败，请重试');
            }
        } finally {
            if (!node) release();
            if (this.loadingScene === focus) {
                this.loadingScene = undefined;
                if (this.isValid) for (const dir of layouts) this.label(dir + '/HUD/book/scene/text').string = '场景';
            }
        }
    }

    protected onDestroy(): void {
        this.portrait?.dispose();
        this.rails.forEach(rail => rail.clear());
    }

    protected showArt(on: boolean): void {
        this.viewing = on;
        this.fit();
    }

    protected fit(): void {
        const { width, height } = view.getVisibleSize();
        const parent = this.node.parent!;
        if (!this.focus || !width || !height || !parent.scale.x) return;
        // 大厅已经按安全区等比缩放，横屏设计是 1920，子页采用 1280。
        const tall = parent.getChildByName('portrait')!.active;
        const dir = tall ? 'portrait' : 'landscape';
        const d = this.part(dir).getComponent(UITransform)!;
        const base = parent.getChildByName(dir)!.getComponent(UITransform)!;
        const ratio = base.width / d.width;
        this.node.setScale(ratio, ratio, 1);
        const scale = parent.scale.x * ratio;
        const w = width / scale, h = height / scale;
        const x = -parent.position.x / scale, y = -parent.position.y / scale;
        this.node.getComponent(UITransform)!.setContentSize(w + 2 * Math.abs(x), h + 2 * Math.abs(y));
        const bg = this.part('Background');
        const art = bg.getComponent(UITransform)!;
        const cover = Math.max(w / art.width, h / art.height);
        bg.setScale(cover, cover, 1);
        bg.setPosition(x + (tall ? (art.width * cover - w) * 0.19 : 0), y);
        for (const name of layouts) this.part(name).active = name === dir;
        const hud = dir + '/HUD';
        const book = this.page === 'book';
        this.part(hud).active = !this.viewing && !this.showingResult;
        this.part(dir + '/Restore').active = this.viewing;
        this.part(dir + '/Results').active = this.showingResult;
        const restore = this.part(dir + '/Restore');
        restore.getComponent(UITransform)!.setContentSize(w, h);
        restore.setPosition(x, y);
        const shade = this.part(dir + '/Results/shade');
        shade.getComponent(UITransform)!.setContentSize(tall ? h * .86 : w * .77, tall ? w : h);
        shade.setPosition(x - (tall ? 0 : w * .115), y - (tall ? h * .07 : 0));
        const top = this.part(hud + '/top');
        top.getComponent(UITransform)!.height = w;
        top.setPosition(x, y + h / 2 - 83);
        const side = this.part(hud + '/side');
        side.active = !tall;
        side.angle = book ? 180 : 0;
        const sideSize = book ? 0.76 : 0.66;
        side.getComponent(UITransform)!.setContentSize(w * sideSize, h);
        side.setPosition(x + (book ? 1 : -1) * w * (1 - sideSize) / 2, y);
        const foot = this.part(hud + '/foot');
        const band = tall ? h * (book ? 0.76 : 0.68) : h * 0.43;
        foot.getComponent(UITransform)!.setContentSize(band, w);
        foot.setPosition(x, y - (h - band) / 2);
        foot.getComponent(Sprite)!.color = hex('#03102a');
        // 竖屏下文字直接叠在立绘上，加深档案区，保留上方角色原色。
        const backdrop = this.part(hud + '/backdrop');
        backdrop.active = tall;
        if (tall) {
            const depth = h * (book ? .78 : .7);
            backdrop.getComponent(UITransform)!.setContentSize(depth, w);
            backdrop.setPosition(x, y - (h - depth) / 2);
        }
        const safe = sys.getSafeAreaRect();
        const dx = Math.max(0, (Math.min(width, safe.width) / scale - d.width) / 2);
        const dy = Math.max(0, (Math.min(height, safe.height) / scale - d.height) / 2);
        this.scene?.resize(w, h, x, y, d.width + dx * 2, d.height + dy * 2);
        const move = (path: string, offsetX: number, offsetY: number) => {
            const item = this.part(hud + '/' + path);
            const home = this.originalPosition(item);
            item.setPosition(home.x + offsetX, home.y + offsetY);
        };
        move('back', -dx, dy);
        move('gem', dx, dy);
        move('eye', dx, dy);
        // 长屏将抽取按钮靠近底部，保留角色、图鉴和说明文字之间的间距。
        for (const key of ['single', 'ten', 'bonus', 'rates', 'book']) {
            move('gacha/' + key, 0, -dy * (key === 'rates' || key === 'book' ? .6 : 1));
        }
        move('book/gacha', 0, -dy * .45);

        // 待机包围框用于全身欣赏，半身按眼睛定位，避免武器、过场特效拉远镜头。
        const { bounds, face } = this.focus.skin;
        const full = this.viewing;
        const s = full ? Math.min((d.width - 42) / bounds.width, (h - 44 - 2 * Math.abs(y)) / bounds.height)
            : tall ? 1.24 : book ? 1.12 : 1.19;
        const center = full || tall ? 0 : book ? -309 : 202;
        const eyeY = d.height / 2 + dy * .6 - (tall ? 248 : 188);
        const actorX = center - (full ? bounds.centerX : face.x) * s;
        const actorY = full ? -bounds.centerY * s : eyeY - face.y * s;
        this.actor.node.setPosition(actorX, actorY);
        this.actor.node.setScale(s, s, 1);
        const hitY = (tall ? 270 : 0) + dy * .6;
        this.part('Interact').setPosition(center, hitY);
        this.part('Loading').setPosition(center, hitY);
    }

    private draw(count: 1 | 10): void {
        if (this.showingResult || this.page !== 'gacha') return;
        const { guest, modal, trial } = this.session;
        if (!guest) return modal.show('祈愿', '当前仅开放游客试玩。');
        const drawn = this.state.draw(count);
        if (!drawn) return modal.show('星钻不足', '本次需要 ' + count * wishCost + ' 星钻\n当前持有 ' + trial.gem + ' 星钻');

        // 同一人物的同一套皮肤合并结算。不同人物使用同名皮肤时仍分开计数。
        const groups = new Map<WishSkin, RewardGroup>();
        for (const reward of drawn) {
            const group = groups.get(reward.skin);
            if (group) group.count++;
            else groups.set(reward.skin, { ...reward, count: 1 });
        }
        this.rewards = Array.from(groups.values());
        this.result(0);
    }

    private result(index: number): void {
        const length = this.rewards.length;
        if (!length) return;
        this.rewardIndex = (index + length) % length;
        const reward = this.rewards[this.rewardIndex];
        const { character, skin, count } = reward;
        const first = this.state.owned(character.id, skin.id) === count;
        for (const dir of layouts) {
            const base = dir + '/Results/reward/';
            this.label(base + 'name').string = character.name;
            this.label(base + 'skin').string = skin.name;
            this.label(base + 'count').string = '× ' + count;
            this.label(base + 'status').string = first ? '首次获得' : '已拥有';
            this.label(base + 'index').string = length > 1 ? (this.rewardIndex + 1) + ' / ' + length : '';
            this.tint(base, skin.color, ['skin', 'count', 'spark', 'left', 'right', 'line', 'lineEnd', 'prev/symbol', 'next/symbol']);
            this.tint(dir + '/Results/', skin.color, ['done/plate']);
            this.part(base + 'prev').active = this.part(base + 'next').active = length > 1;
        }
        this.display(reward);
    }
}
