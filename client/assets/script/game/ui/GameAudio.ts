import { AudioClip } from 'cc';
import { oops } from 'db://oops-framework/core/Oops';

/** 默认包按需加载，热更包复用预载音效。缺少可选音效时不影响界面操作。 */
export async function playEffect(name: 'click' | 'coin' | 'win'): Promise<void> {
    const path = 'audio/' + name;
    try {
        const bundle = oops.res.getBundle('game');
        if (!bundle?.getInfoWithPath(path, AudioClip)) return;
        const clip = oops.res.get(path, AudioClip, 'game') ?? await oops.res.load('game', path, AudioClip);
        if (clip?.isValid && bundle === oops.res.getBundle('game')) {
            await oops.audio.playEffect(clip);
        }
    } catch (error) {
        console.warn('[GameAudio]', path, error);
    }
}
