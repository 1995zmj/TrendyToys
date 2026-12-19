import { Label, sp } from 'cc';
import type { WishReward, WishSkin } from '../WishState';
import type { WishAssets } from './WishAssets';

const maxLoads = 2;

/** 按需加载立绘。每个请求只可展示自己选中的装扮，旧请求不能覆盖快速连点后的选择。 */
export class WishPortrait {
    private readonly actor: sp.Skeleton;
    private readonly status: Label;
    private readonly recent = new Map<WishSkin, sp.SkeletonData>();
    private pending = new Set<WishSkin>();
    private inFlight = 0;
    private waiting = false;
    private current?: WishReward;
    private loaded?: WishSkin;
    private motion = false;

    constructor(actor: sp.Skeleton, status: Label, private readonly assets: WishAssets) {
        this.actor = actor;
        this.status = status;
    }

    async show(reward: WishReward, animate: boolean): Promise<void> {
        const { skin } = reward;
        this.current = reward;
        this.motion = animate;
        this.waiting = false;
        if (this.loaded === skin) {
            this.status.node.active = false;
            this.actor.node.active = true;
            if (animate) this.play();
            return;
        }
        this.actor.node.active = false;
        this.status.string = '立绘加载中…';
        this.status.node.active = true;
        // 连点 A → B → A 时复用首个 A 请求，只让当前选中的装扮更新画面。
        const pending = this.pending;
        if (pending.has(skin)) return;
        const current = () => this.pending === pending && this.current?.skin === skin;
        let acquired: sp.SkeletonData | undefined;
        try {
            let asset = this.recent.get(skin);
            if (!asset) {
                // 等待时只记住最新选择。切回缓存或正在加载的皮肤会取消排队。
                if (this.inFlight >= maxLoads) {
                    this.waiting = true;
                    return;
                }
                pending.add(skin);
                this.inFlight++;
                asset = await this.assets.acquire(skin.skeleton, sp.SkeletonData);
                acquired = asset;
                if (!current()) return;
            }
            const runtime = asset.getRuntimeData();
            if (!runtime?.findSkin(skin.skin) || !runtime.findAnimation(skin.idle)
                || (skin.motion && !runtime.findAnimation(skin.motion))) throw new Error('骨骼或动作无效 ' + skin.skeleton);
            this.loaded = undefined;
            this.actor.skeletonData = asset;
            this.actor.node.active = true;
            this.actor.setSkin(skin.skin);
            this.actor.setSlotsToSetupPose();
            this.actor.setAnimation(0, skin.idle, true);
            this.loaded = skin;
            this.status.node.active = false;
            if (this.motion) this.play();
            // 仅保留最近三套，回看时复用同一个实时骨骼节点。
            this.recent.delete(skin);
            this.recent.set(skin, asset);
            acquired = undefined;
            if (this.recent.size > 3) {
                const oldest = this.recent.keys().next().value!;
                this.recent.get(oldest)!.decRef();
                this.recent.delete(oldest);
            }
        } catch (error) {
            if (!current()) return;
            console.warn('[WishPortrait]', error);
            this.loaded = undefined;
            this.actor.node.active = false;
            this.actor.skeletonData = null;
            this.status.node.active = true;
            this.status.string = '立绘加载失败，点击重试';
        } finally {
            acquired?.decRef();
            if (pending.delete(skin)) {
                this.inFlight--;
                if (this.waiting && this.current) void this.show(this.current, this.motion);
            }
        }
    }

    play(): void {
        if (!this.current) return;
        const { skin } = this.current;
        if (!this.actor.node.active) {
            if (this.pending.has(skin)) this.motion = true;
            else void this.show(this.current, true);
            return;
        }
        if (!skin.motion) return;
        this.actor.setAnimation(0, skin.motion, false);
        this.actor.addAnimation(0, skin.idle, true, 0);
    }

    dispose(): void {
        // 引擎加载不能中止。新页面使用新集合，旧请求仍占并发名额，返回后只释放引用。
        this.pending = new Set();
        this.waiting = false;
        this.current = undefined;
        this.loaded = undefined;
        if (this.actor.isValid) {
            this.actor.node.active = false;
            this.actor.skeletonData = null;
        }
        this.recent.forEach(asset => asset.decRef());
        this.recent.clear();
    }
}
