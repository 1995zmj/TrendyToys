import { _decorator, Asset, BlockInputEvents, Button, instantiate, isValid, JsonAsset, Label, Node, Prefab, sp, Sprite, SpriteFrame } from 'cc';
import { oops } from 'db://oops-framework/core/Oops';
import type { TrialSession } from '../TrialSession';
import type { PlayerViewModel } from './PlayerViewModel';
import type { WishPool, WishReward, WishSkin, WishState } from '../WishState';
import type { AccountWish } from '../wish/AccountWish';
import type { ServerDraw, WishApiError } from '../wish/WishApi';
import { wishTables } from '../GameTables';
import { WishBinding } from '../bindings/WishBinding';
import { WishBookBinding } from '../bindings/WishBookBinding';
import { WishResultBinding } from '../bindings/WishResultBinding';
import { BaseView } from '../ui/BaseView';
import type { DialogScope } from '../ui/CommonDialog';
import { playWishSound } from '../ui/GameAudio';
import { showToast } from '../ui/Toast';
import { hex } from '../ui/UiKit';
import { WishStageAsset } from '../ui/UIAssets';
import { applyLayout, readViewport } from '../ui/ViewLayout';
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
    homeLayout: Node;
    trial: TrialSession;
    player: PlayerViewModel;
    modal: DialogScope;
    leave: () => void;
    accountWish?: AccountWish;
    relogin?: () => void | Promise<void>;
}

interface RewardGroup extends WishReward {
    count: number;
    first?: boolean;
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
    private ui!: WishBinding;
    private book!: WishBookBinding;
    private results!: WishResultBinding;
    private portrait!: WishPortrait;
    private reveal?: WishReveal;
    private scene?: WishTimelineScene | PortraitScene;
    private loadingScene?: { focus: WishReward };
    private assets!: WishAssets;
    private rails!: { featured: WishRail; avatar: WishRail; outfit: WishRail };
    private pool?: WishPool;
    private openCount = 0;
    private checkTime = 0;
    private waiting = false;
    private target?: WishPage;
    private pendingReveal?: ServerDraw;
    private resultPoolId?: string;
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
        this.state = session.trial.getWishState(wishTables);
        this.ui = this.requireBinding(WishBinding);
        this.book = this.requireBinding(WishBookBinding);
        this.results = this.requireBinding(WishResultBinding);
        const { ui, book, results } = this;
        this.portrait = new WishPortrait(ui.actor, ui.loading, this.assets);
        const spec: { avatar: RailSpec; outfit: RailSpec } = JSON.parse(this.railsJson);
        // 此时预制体尚未激活，在复制头像模板和绑定数据之前先应用当前方向。
        applyLayout(ui.layout, readViewport()?.portrait ?? true);
        this.node.addComponent(BlockInputEvents);
        this.button(ui.interact, () => this.portrait.play(), Button.Transition.NONE);
        session.player.bindLabel('gem', ui.gemValue);
        this.button(ui.back, session.leave);
        this.button(ui.eye, () => this.showArt(true));
        this.button(ui.restore.node, () => this.showArt(false), Button.Transition.NONE);
        this.button(ui.bookButton, () => { if (!this.waiting) this.render('book'); });
        this.button(ui.rates, () => this.showRates());
        this.button(ui.poolPrev, () => this.switchPool(-1));
        this.button(ui.poolNext, () => this.switchPool(1));
        this.button(ui.single, () => this.draw(1));
        this.button(ui.ten, () => this.draw(10));
        this.button(book.gachaButton, () => this.show('gacha'));
        this.button(book.action, () => this.portrait.play());
        this.button(book.sceneButton, () => void this.openScene());
        this.rails = {
            featured: new WishRail(ui.outfit, { arrows: ui.outfitArrows, symbols: ui.outfitSymbols },
                spec.outfit, i => this.select(this.pool!.rates[i]), this.assets),
            avatar: new WishRail(book.avatar, { arrows: book.avatarArrows, symbols: book.avatarSymbols },
                spec.avatar, i => this.browse(i), this.assets),
            // 图鉴中皮肤名两侧的箭头逐套切换，皮肤不满一页时也可使用。
            outfit: new WishRail(book.outfit, {
                arrows: book.outfitArrows, symbols: book.outfitSymbols, alwaysArrows: true,
            }, spec.outfit, i => {
                const character = this.state.characters[this.selected];
                this.select({ character, skin: character.skins[i] });
            }, this.assets),
        };
        this.button(results.prev, () => this.result(this.rewardIndex - 1));
        this.button(results.next, () => this.result(this.rewardIndex + 1));
        this.button(results.done, () => {
            // 恢复的是已下架的旧单时，不直接展示未同步保底的其他奖池。
            this.render(this.resultPoolId && this.resultPoolId !== this.state.pool?.id ? 'book' : 'gacha');
        });
        this.button(results.bookButton, () => {
            const { character, skin } = this.focus;
            this.state.selectSkin(character.id, skin.id);
            this.selected = this.state.characters.indexOf(character);
            this.render('book');
        });
    }

    private switchPool(delta: number): void {
        if (this.waiting || this.showingResult || this.page !== 'gacha') return;
        const open = this.state.openPools;
        const index = open.findIndex(item => item === this.pool);
        if (index >= 0) {
            const id = open[(index + delta + open.length) % open.length].id;
            if (!this.session.trial.guest) return this.syncAccount('gacha', id);
            this.state.selectPool(id);
        }
        this.show('gacha');
    }

    private showPool(pool: WishPool): void {
        const { ui } = this;
        const open = this.state.openPools;
        this.openCount = open.length;
        const period = pool.startAt && pool.endAt ? `北京时间  ${pool.startAt} 至 ${pool.endAt}`
            : pool.startAt ? `北京时间  ${pool.startAt} 起`
            : pool.endAt ? `北京时间  ${pool.endAt} 截止` : '常驻奖池';
        const pity = pool.pityCount
            ? `保底 ${this.state.pity} / ${pool.pityCount}  ·  最多 ${Math.max(1, pool.pityCount - this.state.pity)} 抽获 ${pool.pityStars} 星及以上`
            : `本池共 ${pool.rates.length} 套皮肤  ·  无保底`;
        ui.poolPrev.active = ui.poolNext.active = open.length > 1;
        ui.series.string = open.length > 1
            ? `奖池  ${open.indexOf(pool) + 1} / ${open.length}` : '星  海  列  车';
        ui.poolTitle.string = pool.name;
        ui.period.string = period;
        ui.bonus.string = pity;
        const cost = (count: number) => pool.costName + ' × ' + (count * pool.unitCost).toLocaleString('en-US');
        ui.singleCost.string = cost(1);
        ui.tenCost.string = cost(10);
    }

    private showRates(): void {
        const pool = this.pool;
        if (!pool || this.waiting) return;
        const { pityCount, pityStars, starRates, rates } = pool;
        const rules = [
            `每抽 ${pool.unitCost} ${pool.costName}，十连按顺序结算`,
            ...(pityCount ? [
                `${pityCount} 抽内必得至少 ${pityStars} 星皮肤`,
                `获得 ${pityStars} 星及以上即重置本池进度`,
            ] : ['本池无保底，每抽按基础概率结算']),
            this.session.trial.guest ? '重复获得累计数量，游客退出登录后重置' : '重复获得累计数量，保底进度按账号和奖池保存',
        ];
        const pages = [{ title: pool.name + ' · 祈愿规则', rows: rules }];
        const summary = pityCount ? '基础概率  /  保底概率' : '基础概率';
        const odds = (item: { percent: string; pityPercent?: string }) =>
            item.percent + (pityCount ? '  /  ' + (item.pityPercent || '0%') : '');
        function add(title: string, rows: string[]) {
            for (let i = 0; i < rows.length; i += 3) pages.push({ title, rows: [summary, ...rows.slice(i, i + 3)] });
        }
        add('星级概率', starRates.map(item => '★'.repeat(item.stars) + '    ' + odds(item)));
        add('皮肤明细', rates.map(item =>
            `${item.skin.stars}★  ${item.character.name}·${item.skin.name}   ${odds(item)}`));
        const present = (page: number) => {
            if (this.pool !== pool) return;
            const { title, rows } = pages[page];
            const next = (page + 1) % pages.length;
            this.session.modal.show(title + `  ${page + 1}/${pages.length}`, rows.join('\n'),
                [[next ? '下一页' : '返回规则', () => present(next)], ['关闭']]);
        };
        present(0);
    }

    show(page: WishPage): void {
        if (this.session.trial.guest) return this.render(page);
        if (this.waiting && this.node.active) return;
        // 大厅进来时保留返回按钮，不展示上次打开的价格或进度。
        if (!this.node.active) {
            this.target = page;
            this.rewards = [];
            this.viewing = false;
            const character = this.state.characters[this.selected];
            this.focus = { character, skin: this.state.skinFor(character.id) };
            this.node.active = true;
            const { ui, book } = this;
            ui.actor.node.active = false;
            ui.loading.node.active = true;
            ui.loading.string = '正在同步祈愿数据…';
            book.panel.active = ui.gacha.active = false;
            ui.caption.string = page === 'book' ? '图鉴' : '祈愿';
            this.fit();
            // 返回大厅后立即重进，复用还在等待的同一笔请求。
            if (this.waiting) return;
        }
        this.syncAccount(page);
    }

    private syncAccount(page: WishPage, poolId?: string): void {
        const { accountWish, modal } = this.session;
        if (!accountWish) {
            this.render('book');
            return modal.show('祈愿', '账号祈愿服务未连接，请重新登录。');
        }
        void this.requestAccount(page, () => accountWish.sync(this.state, poolId));
    }

    private async requestAccount(page: WishPage, work: () => Promise<ServerDraw | undefined>, drawing = false): Promise<void> {
        const { accountWish, player, modal } = this.session;
        if (!accountWish || accountWish.disposed || this.waiting) return;
        this.waiting = true;
        this.target = page;
        this.loadingScene = undefined;
        const progress = this.pool ? this.ui.bonus : this.book.progress;
        progress.string = drawing ? '正在确认祈愿结果…' : '正在同步祈愿数据…';
        let order: ServerDraw | undefined;
        let failure: WishApiError | undefined;
        try {
            order = await work();
        } catch (error) {
            failure = error as WishApiError;
        } finally {
            this.waiting = false;
        }
        if (accountWish.disposed || this.isValid === false) return;
        // 玩家可能已经回到大厅。立即刷新同一会话的余额，奖励留到再次进入时揭晓。
        if (accountWish.inventory) player.replaceAccount(accountWish.inventory);
        if (order) this.pendingReveal = order;
        if (!this.target || !this.node.active) return;
        const target = this.target;
        if (failure) {
            const balanceError = ['INSUFFICIENT_GEMS', 'INSUFFICIENT_ASSET', 'INVENTORY_LIMIT'].includes(failure.code);
            this.render(balanceError && this.state.pool ? 'gacha' : 'book');
            return this.accountError(failure, target);
        }
        order = this.pendingReveal;
        if (!order) return this.render(target);
        this.pendingReveal = undefined;
        const drawn: WishReward[] = [];
        for (const id of order.rewards) {
            const reward = this.state.rewardById(id);
            if (!reward) {
                this.render('book');
                return modal.show('祈愿已结算', '奖励已发放，请更新客户端后在图鉴中查看。');
            }
            drawn.push(reward);
        }
        this.resultPoolId = order.pool_id;
        this.presentDraw(drawn, order.count, order.new_skin_ids);
    }

    private accountError(error: WishApiError, page: WishPage): void {
        const { accountWish, modal, relogin, leave } = this.session;
        if (['UNAUTHENTICATED', 'GUEST_ALREADY_BOUND', 'PLAYER_BLOCKED'].includes(error.code)) {
            return modal.show('登录状态异常', error.message, [['重新登录', relogin], ['返回大厅', leave]]);
        }
        if (error.code === 'WISH_REVIEW' && accountWish) {
            return modal.show('本机祈愿记录损坏', error.message, [['确认清理', () => {
                accountWish.clearDamagedRecord();
                this.show(page);
            }], ['稍后核对']]);
        }
        if (error.code === 'WISH_RESOURCES') return modal.show('奖池资源不完整', error.message);
        const pool = this.state.pool;
        const pending = accountWish?.unresolved;
        if (error.code === 'WISH_PENDING' && accountWish && pending && pool
            && pool.id === pending.pool_id && pool.version === pending.pool_version) {
            const { count } = pending;
            const retry = () => void this.requestAccount('gacha', () => accountWish.retry(this.state), true);
            return modal.show('上次祈愿待确认', `暂未查到「${pool.name}」${count} 抽的结果。\n若此前未扣费，重试将消耗 ${count * pool.unitCost} ${pool.costName}。`,
                [['重试原单', retry], ['稍后核对']]);
        }
        const message = pending ? '上次祈愿尚未确认，请联网核对订单。'
            : error.code ? error.message : '祈愿服务暂不可用，请稍后重试。';
        modal.show('祈愿', message, [[pending ? '核对订单' : '刷新', () => this.show(page)], ['关闭']]);
    }

    private render(page: WishPage): void {
        this.reveal?.cancel();
        const pool = this.state.pool;
        if (page === 'gacha' && !pool) {
            const next = this.state.nextPool;
            const pending = next ? `「${next.name}」将于北京时间\n${next.startAt} 开放` : '可先到图鉴欣赏已开放的皮肤。';
            if (this.state.accountPoolsUnavailable) this.session.modal.show('奖池资源不完整', '请更新客户端后再祈愿。');
            else this.session.modal.show('暂无开放奖池', pending);
            page = 'book';
        }
        this.pool = page === 'gacha' ? pool : undefined;
        if (this.pool) this.showPool(this.pool);
        if (page !== this.page) this.clearRails();
        this.page = page;
        this.viewing = false;
        this.rewards = [];
        const { ui, book } = this;
        const other = this.pool && this.pool.costId !== 'gem' ? this.pool : undefined;
        ui.gemIcon.active = ui.gemValue.node.active = !other;
        ui.otherValue.node.active = !!other;
        if (other) {
            const inventory = this.session.trial.guest ? this.session.trial.inventory : this.session.player.account;
            const amount = inventory ? (inventory[other.costId] ?? 0).toLocaleString('en-US') : '—';
            ui.otherValue.string = other.costName + ' ' + amount;
        }
        ui.gacha.active = page === 'gacha';
        book.panel.active = page === 'book';
        ui.caption.string = page === 'book' ? '图鉴' : '祈愿';
        this.node.active = true;
        this.browse(this.selected);
    }

    private browse(index: number): void {
        const { characters } = this.state;
        const character = characters[index];
        if (!character) return;
        this.selected = index;
        const skin = this.state.skinFor(character.id);
        if (this.pool) {
            const { rates } = this.pool;
            const featured = rates.find(entry => entry.skin === skin)
                ?? rates.find(entry => entry.character === character) ?? rates[0];
            this.selected = characters.indexOf(featured.character);
            const current = rates.indexOf(featured);
            const { ui } = this;
            this.rails.featured.render(rates.length, current, i => this.card(rates[i].skin));
            ui.subtitle.string = '皮肤预览    ' + (current + 1) + ' / ' + rates.length;
            ui.featuredName.string = featured.character.name;
            ui.featuredTitle.string = featured.skin.name;
            ui.featuredStory.string = '★'.repeat(featured.skin.stars) + '   /   皮肤 ' + featured.skin.id;
            this.tint(featured.skin.color, ui.featuredTitle, ...ui.accents);
            this.display(featured);
            return;
        }
        const { guest } = this.session.trial;
        const { skins } = character;
        const account = this.session.player.account;
        const owned = guest ? this.state.owned(character.id, skin.id) : (account?.[character.id + skin.id] ?? 0);
        let progress = '皮肤预览';
        if (guest) {
            const total = this.state.collectible;
            if (total) progress = `皮肤   ${this.state.collected} / ${total}`;
        } else if (account) {
            const ids = characters.reduce<string[]>((all, role) => all.concat(role.skins.map(item => role.id + item.id)), []);
            progress = `皮肤   ${ids.filter(id => account[id]).length} / ${ids.length}`;
        }
        const available = this.state.openPools.some(pool => pool.rates.some(rate => rate.skin === skin));
        const current = skins.indexOf(skin);
        const { book } = this;
        this.rails.avatar.render(characters.length, index, i => ({
            image: characters[i].avatar, code: characters[i].id.slice(4), color: this.state.skinFor(characters[i].id).color,
        }));
        this.rails.outfit.render(skins.length, current, i => this.card(skins[i]));
        book.progress.string = progress;
        book.profileName.string = character.name;
        book.profileTitle.string = character.title;
        book.story.string = character.story;
        book.count.string = owned ? '持有 ' + owned
            : (!guest && !account) || !available ? '仅展示' : '未获得';
        book.skinName.string = skin.name;
        book.skinIndex.string = '★'.repeat(skin.stars) + '    ·    ' + (current + 1) + ' / ' + skins.length;
        book.action.active = !!skin.motion;
        book.sceneButton.active = !!skin.scene;
        book.sceneText.string = '场景';
        this.tint(skin.color, book.profileTitle, book.skinName, ...book.accents);
        this.display({ character, skin });
    }

    private select(reward: WishReward): void {
        this.state.selectSkin(reward.character.id, reward.skin.id);
        this.browse(this.state.characters.indexOf(reward.character));
    }

    private card(skin: WishSkin) {
        return { image: skin.avatar, code: skin.id, color: skin.color };
    }

    private tint(color: string, ...targets: (Label | Sprite)[]): void {
        const tint = hex(color);
        for (const target of targets) target.color = tint;
    }

    private display(reward: WishReward, animate = this.showingResult): void {
        this.focus = reward;
        this.fit();
        void this.portrait.show(reward, animate);
    }

    private async openScene(): Promise<void> {
        const focus = this.focus;
        const name = focus.skin.scene;
        if (!name || this.waiting || this.scene || this.loadingScene?.focus === focus) return;
        const request = { focus };
        this.loadingScene = request;
        this.book.sceneText.string = '加载中…';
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
            this.ui.actor.paused = true;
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
                if (this.isValid) this.book.sceneText.string = '场景';
            }
        }
    }

    private closeScene(): void {
        if (!this.scene) return;
        this.scene.node.active = false;
        this.scene.node.destroy();
        this.scene = undefined;
        this.ui.actor.paused = false;
    }

    /** 回大厅时保留试玩会话，释放本次浏览持有的立绘、头像和场景。 */
    leaveStage(): void {
        this.target = undefined;
        this.reveal?.cancel();
        this.node.active = false;
        this.closeScene();
        this.clearAssets();
    }

    private clearAssets(): void {
        this.loadingScene = undefined;
        this.portrait?.dispose();
        this.clearRails();
    }

    private clearRails(): void {
        if (this.rails) for (const rail of Object.values(this.rails)) rail.clear();
    }

    protected onDestroy(): void {
        this.target = undefined;
        this.reveal?.dispose();
        this.clearAssets();
        super.onDestroy();
    }

    private showArt(on: boolean): void {
        if (this.waiting) return;
        this.viewing = on;
        this.fit();
    }

    protected fit(): void {
        if (!this.focus) return;
        fitWishLayout({
            homeLayout: this.session.homeLayout,
            ui: this.ui,
            book: this.book,
            results: this.results,
            skin: this.focus.skin,
            inBook: this.page === 'book',
            viewing: this.viewing,
            showingResult: this.showingResult,
            revealing: this.reveal?.pending,
            overlay: this.scene ?? this.reveal,
        });
        for (const rail of Object.values(this.rails)) rail.resize();
    }

    protected update(dt: number): void {
        this.reveal?.update(dt);
        if (!this.session.trial.guest || this.showingResult || this.viewing || this.page !== 'gacha' || !this.node.active) return;
        this.checkTime += dt;
        if (this.checkTime < 1) return;
        this.checkTime = 0;
        if (this.pool !== this.state.pool || this.openCount !== this.state.openPools.length) this.show('gacha');
    }

    private draw(count: 1 | 10): void {
        if (this.waiting || this.showingResult || this.page !== 'gacha') return;
        const { modal, trial, accountWish } = this.session;
        const pool = this.pool;
        if (!trial.guest) {
            if (!accountWish || !pool?.version) return modal.show('祈愿', '账号祈愿服务未连接，请重新登录。');
            void this.requestAccount('gacha', () => accountWish.draw(this.state, count, pool.id), true);
            return;
        }
        const drawn = pool && this.state.draw(count, pool.id);
        if (!pool || !drawn) {
            if (!pool || this.state.pool !== pool) {
                this.show('gacha');
                if (this.pool) modal.show('奖池已变更', '请确认当前奖池及消耗后再祈愿。');
                return;
            }
            const { costName, costId, unitCost } = pool;
            return modal.show(costName + '不足', `本次需要 ${count * unitCost} ${costName}\n当前持有 ${trial.inventory[costId]} ${costName}`);
        }

        this.presentDraw(drawn, count);
    }

    private presentDraw(drawn: WishReward[], count: 1 | 10, newSkins?: readonly string[]): void {
        // 同一人物的同一套皮肤合并结算。不同人物使用同名皮肤时仍分开计数。
        const groups = new Map<WishSkin, RewardGroup>();
        for (const reward of drawn) {
            const group = groups.get(reward.skin);
            if (group) group.count++;
            else groups.set(reward.skin, { ...reward, count: 1, first: newSkins?.includes(reward.character.id + reward.skin.id) });
        }
        this.rewards = Array.from(groups.values());
        // 扣费、入库已经完成。过场只展示本次结果，跳过时也不会再次抽取。
        if (this.gatePrefab) {
            try {
                this.reveal ??= new WishReveal(this.results, this.gatePrefab, () => this.result(0));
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
        const first = reward.first ?? (this.state.owned(character.id, skin.id) === count);
        const { results } = this;
        results.characterName.string = character.name;
        results.skinName.string = skin.name;
        results.count.string = '× ' + count;
        results.status.string = '★'.repeat(skin.stars) + (first ? '  首次获得' : '  已拥有');
        results.index.string = length > 1 ? (this.rewardIndex + 1) + ' / ' + length : '';
        this.tint(skin.color, results.skinName, results.count, ...results.accents, ...results.symbols);
        results.prev.active = results.next.active = length > 1;
        this.display(reward);
    }
}
