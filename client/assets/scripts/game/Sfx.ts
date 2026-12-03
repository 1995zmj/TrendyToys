import { AudioClip, AudioSource, Node, resources } from 'cc';

const CLIP_NAMES = ['click', 'drop', 'clunk', 'coin', 'win', 'fail'] as const;
export type SfxName = (typeof CLIP_NAMES)[number];

/**
 * 极简音效播放器。
 * 音频文件放在 resources/audio 下，首次进入静默预加载；加载失败不影响玩法。
 */
export class Sfx {
    private _source: AudioSource | null = null;
    private readonly _clips = new Map<string, AudioClip>();

    init(host: Node): void {
        if (!this._source) {
            this._source = host.addComponent(AudioSource);
            this._source.playOnAwake = false;
        }
        for (const name of CLIP_NAMES) {
            resources.load(`audio/${name}`, AudioClip, (err, clip) => {
                if (!err && clip) {
                    this._clips.set(name, clip);
                }
            });
        }
    }

    play(name: SfxName, volume = 0.7): void {
        const clip = this._clips.get(name);
        if (!clip || !this._source) {
            return;
        }
        this._source.playOneShot(clip, volume);
    }
}
