import { Label, sp } from 'cc';
import { WishReward, WishSkin } from '../WishState';
import type { WishAssets } from './WishAssets';

/** 按需加载立绘。每个请求只可展示自己选中的装扮，旧请求不能覆盖快速连点后的选择。 */
export class WishPortrait {
    private readonly actor: sp.Skeleton;
    private readonly status: Label;
    private readonly recent = new Map<WishSkin, sp.SkeletonData>();
    private readonly pending = new Set<WishSkin>();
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
        if (this.pending.has(skin)) return;
        let acquired: sp.SkeletonData | undefined;
        try {
            let asset = this.recent.get(skin);
            if (!asset) {
                this.pending.add(skin);
                asset = await this.assets.acquire(skin.skeleton, sp.SkeletonData);
                acquired = asset;
                if (this.current?.skin !== skin) return;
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
            if (this.current?.skin !== skin) return;
            console.warn('[WishPortrait]', error);
            this.actor.node.active = false;
            this.status.node.active = true;
            this.status.string = '立绘加载失败，点击重试';
        } finally {
            this.pending.delete(skin);
            acquired?.decRef();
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
        this.current = undefined;
        this.recent.forEach(asset => asset.decRef());
        this.recent.clear();
    }
}
