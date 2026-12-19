import { AudioClip } from 'cc';
import { oops } from 'db://oops-framework/core/Oops';

interface Playback {
    stopped: boolean;
    release?: () => void;
}

export function playEffect(name: 'click' | 'coin' | 'win'): Promise<void> {
    return play(name);
}

/** 跳过动画或离开页面时调用返回的停止函数，尚未加载完的音效也会取消。 */
export function playWishSound(name: 'wish-rise' | 'wish-bloom'): () => void {
    const playback: Playback = { stopped: false };
    void play(name, playback);
    return () => {
        if (playback.stopped) return;
        playback.stopped = true;
        playback.release?.();
    };
}

/** 默认包按需加载，热更包复用预载音效。旧包开出奖品时沿用 win。 */
async function play(name: string, playback?: Playback): Promise<void> {
    const bundle = oops.res?.getBundle('game');
    const audio = oops.audio;
    if (!bundle || !audio) return;
    const current = () => !playback?.stopped && bundle === oops.res?.getBundle('game');
    const paths = name === 'wish-bloom' ? ['audio/wish-bloom', 'audio/win'] : ['audio/' + name];
    for (const path of paths) {
        try {
            if (!current()) return;
            if (!bundle.getInfoWithPath(path, AudioClip)) continue;
            const clip = oops.res.get(path, AudioClip, 'game') ?? await oops.res.load('game', path, AudioClip);
            if (!current()) return;
            if (!clip?.isValid) continue;

            const params = { bundle: 'game' };
            const effect = await audio.playEffect(clip, params);
            if (playback && effect) {
                // Oops 自动回收后复用播放器时 aeid 不变，用本次传入的 params 判断归属。
                const release = () => {
                    if (effect.params === params) audio.putEffect(effect);
                };
                if (current()) playback.release = release;
                else release();
            }
            return;
        } catch (error) {
            console.warn('[GameAudio]', path, error);
        }
    }
}
