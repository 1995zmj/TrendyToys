import { _decorator, Asset, BlockInputEvents, Button, instantiate, isValid, JsonAsset, Label, Node, Prefab, sp, Sprite, SpriteFrame } from 'cc';
import { oops } from 'db://oops-framework/core/Oops';
import type { TrialSession } from '../TrialSession';
import type { PlayerViewModel } from './PlayerViewModel';
import { WishReward, WishSkin, wishCost, WishState } from '../WishState';
import { BaseView } from '../ui/BaseView';
import type { DialogScope } from '../ui/CommonDialog';
import { playWishSound } from '../ui/GameAudio';
import { showToast } from '../ui/Toast';
import { hex } from '../ui/UiKit';
import { WishStageAsset } from '../ui/UIAssets';
import { layouts, originalPosition } from '../ui/ViewLayout';
import { fitWishLayout } from './WishLayout';
import { RailSpec, WishRail } from './WishRail';
import { WishPortrait } from './WishPortrait';
import { WishReveal } from './WishReveal';
import { WishTimelineScene } from './WishTimelineScene';
import { PortraitScene } from './PortraitScene';
import { WishAssets, WishCatalog } from './WishAssets';

const { ccclass, property } = _decorator;
export type WishPage = 'gacha' | 'book';

interface WishSession {
    trial: TrialSession;
    player: PlayerViewModel;
    modal: DialogScope;
    leave: () => void;
}

interface RewardGroup extends WishReward {
    count: number;
}

/** 人物用于浏览，只有皮肤参与抽取和收藏。横竖屏及结算共用一个实时骨骼。 */
@ccclass('WishStage')
export class WishStage extends BaseView {
    // 角色骨骼、头像和场景背景均按需加载。
    @property(JsonAsset) private catalog: JsonAsset | null = null;
    @property(Prefab) private gatePrefab: Prefab | null = null;
    @property private railsJson = '';

    private session!: WishSession;
    private state!: WishState;
    private actor!: sp.Skeleton;
    private portrait!: WishPortrait;
    private reveal?: WishReveal;
    private scene?: WishTimelineScene | PortraitScene;
    private loadingScene?: { focus: WishReward };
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
        this.state = session.trial.getWishState(catalog.characters);
        this.actor = this.part('Actor').getComponent(sp.Skeleton)!;
        this.portrait = new WishPortrait(this.actor, this.label('Loading'), this.assets);
        this.pool = this.state.rates;
        const spec: { avatar: RailSpec; outfit: RailSpec } = JSON.parse(this.railsJson);
        this.node.addComponent(BlockInputEvents);
        this.button('Interact', () => this.portrait.play(), Button.Transition.NONE);
        for (const dir of layouts) {
            const hud = dir + '/HUD/';
            const book = hud + 'book/';
            session.player.bindLabel('gem', this.label(hud + 'gem/value'));
            this.button(hud + 'back', session.leave);
            this.button(hud + 'eye', () => this.showArt(true));
            this.button(dir + '/Restore', () => this.showArt(false), Button.Transition.NONE);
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
        this.reveal?.cancel();
        if (page !== this.page) this.rails.forEach(rail => rail.clear());
        this.page = page;
        this.viewing = false;
        this.rewards = [];
        for (const layout of layouts) {
            const hud = layout + '/HUD/';
            this.part(hud + 'gacha').active = page === 'gacha';
            this.part(hud + 'book').active = page === 'book';
            this.label(hud + 'back/caption').string = page === 'book' ? '图鉴' : '祈愿';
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
        const { guest } = this.session.trial;
        const { skins } = character;
        const account = this.session.player.account;
        const owned = guest ? this.state.owned(character.id, skin.id) : (account?.[character.id + skin.id] ?? 0);
        let progress = '皮肤预览';
        if (guest) {
            progress = '皮肤   ' + this.state.collected + ' / ' + this.pool.length;
        } else if (account) {
            // 新手赠送的皮肤可能不在当期祈愿池内。
            const ids = characters.flatMap(role => role.skins.map(item => role.id + item.id));
            progress = '皮肤   ' + ids.filter(id => account[id]).length + ' / ' + ids.length;
        }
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
            this.label(base + 'profile/count').string = owned ? '持有 ' + owned
                : (!guest && !account) || !skin.weight ? '仅展示' : '未获得';
            this.label(base + 'skin/label').string = skin.name;
            this.label(base + 'skin/index').string = '皮肤 ' + skin.id + '    ·    ' + (current + 1) + ' / ' + skins.length;
            this.part(base + 'action').active = !!skin.motion;
            this.part(base + 'scene').active = !!skin.scene;
            this.label(base + 'scene/text').string = '场景';
            if (dir === 'landscape') {
                const action = this.part(base + 'action');
                const pos = originalPosition(action);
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

    private display(reward: WishReward, animate = this.showingResult): void {
        this.focus = reward;
        this.fit();
        void this.portrait.show(reward, animate);
    }

    private async openScene(): Promise<void> {
        const focus = this.focus;
        const name = focus.skin.scene;
        if (!name || this.scene || this.loadingScene?.focus === focus) return;
        const request = { focus };
        this.loadingScene = request;
        for (const dir of layouts) this.label(dir + '/HUD/book/scene/text').string = '加载中…';
        const current = () => this.loadingScene === request && isValid(this, true)
            && this.node.activeInHierarchy && this.focus === focus && !this.viewing;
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
            const close = () => { if (this.scene === scene) this.closeScene(); };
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
                const text = '场景加载失败，请重试';
                if (!await showToast(text, current) && current()) this.session.modal.show('图鉴', text);
            }
        } finally {
            if (!node) release();
            if (this.loadingScene === request) {
                this.loadingScene = undefined;
                if (this.isValid) for (const dir of layouts) this.label(dir + '/HUD/book/scene/text').string = '场景';
            }
        }
    }

    private closeScene(): void {
        if (!this.scene) return;
        this.scene.node.active = false;
        this.scene.node.destroy();
        this.scene = undefined;
        this.actor.paused = false;
    }

    /** 回大厅时保留试玩会话，释放本次浏览持有的立绘、头像和场景。 */
    leaveStage(): void {
        this.reveal?.cancel();
        this.node.active = false;
        this.closeScene();
        this.clearAssets();
    }

    private clearAssets(): void {
        this.loadingScene = undefined;
        this.portrait?.dispose();
        this.rails.forEach(rail => rail.clear());
    }

    protected onDestroy(): void {
        this.reveal?.dispose();
        this.clearAssets();
        super.onDestroy();
    }

    private showArt(on: boolean): void {
        this.viewing = on;
        this.fit();
    }

    protected fit(): void {
        if (!this.focus) return;
        fitWishLayout({
            root: this.node,
            actor: this.actor.node,
            part: path => this.part(path),
            skin: this.focus.skin,
            book: this.page === 'book',
            viewing: this.viewing,
            showingResult: this.showingResult,
            revealing: this.reveal?.pending,
            overlay: this.scene ?? this.reveal,
        });
    }

    protected update(dt: number): void {
        this.reveal?.update(dt);
    }

    private draw(count: 1 | 10): void {
        if (this.showingResult || this.page !== 'gacha') return;
        const { modal, trial } = this.session;
        if (!trial.guest) return modal.show('祈愿', '当前仅开放游客试玩。');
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
        // 扣费、入库已经完成。过场只展示本次结果，跳过时也不会再次抽取。
        if (this.gatePrefab) {
            try {
                this.reveal ??= new WishReveal(this.node, this.gatePrefab, () => this.result(0));
                this.reveal.play(count, drawn[0].skin.color);
                this.display(this.rewards[0], false);
                return;
            } catch (error) {
                this.reveal?.cancel();
                console.warn('[WishStage] 祈愿动画不可用', error);
            }
        }
        // 旧资源包没有星门特效。
        playWishSound('wish-bloom');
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
