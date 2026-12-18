import type { sp } from 'cc';
import type { Pose } from './Timeline';

/** 只控制由时间轴独占的实时骨骼。空动作隐藏节点，其他动作以轨道 0 绝对时间采样。 */
export function applySpinePose(actor: sp.Skeleton, pose: Pose | null): void {
    actor.node.active = !!pose;
    if (!pose) return;
    let entry = actor.getCurrent(0);
    if (entry?.animation.name !== pose.clip) {
        actor.clearAnimations();
        entry = actor.setAnimation(0, pose.clip, false);
    }
    if (!entry) throw Error('无法定位动作 ' + pose.clip);
    entry.trackTime = pose.time;
    // 立即应用姿势，并阻止 SkeletonSystem 在 postUpdate 再推进一次。
    actor.paused = false;
    try { actor.updateAnimation(0); }
    finally { actor.paused = true; }
}
