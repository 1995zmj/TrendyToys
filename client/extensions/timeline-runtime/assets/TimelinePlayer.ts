import { _decorator, Component, JsonAsset } from 'cc';
import { sampleTimeline, validateAsset } from './Timeline';
import type { TimelineAsset, TimelineProfile, TimelineSample } from './Timeline';

const { ccclass, menu, property } = _decorator;
type Render = (shot: TimelineSample) => void;

/** 场景只负责把采样结果应用到节点。播放、暂停、跳帧、循环由该组件统一控制。 */
@ccclass('TimelinePlayer')
@menu('Timeline/TimelinePlayer')
export class TimelinePlayer extends Component {
    @property(JsonAsset) timeline: JsonAsset | null = null;

    private binding?: { data: TimelineAsset; profile: TimelineProfile; render: Render };
    private cursor = 0;
    private playing = false;

    get frame(): number { return this.cursor; }
    get isPlaying(): boolean { return this.playing; }

    /** 使用属性检查器中指定的 JSON。绑定后调用 replay() 或 seek() 显示首帧。 */
    bind(profile: TimelineProfile, render: Render): TimelineAsset {
        if (!this.timeline) throw Error('请为 TimelinePlayer 指定 JSON 资源，或调用 bindData()');
        return this.bindData(this.timeline.json as TimelineAsset, profile, render);
    }

    /** 接受动态加载的数据。校验失败时保留上一次有效的绑定。 */
    bindData(data: TimelineAsset, profile: TimelineProfile, render: Render): TimelineAsset {
        validateAsset(data, profile);
        if (typeof render !== 'function') throw Error('请提供时间轴渲染回调');
        this.unbind();
        this.binding = { data, profile, render };
        return data;
    }

    unbind(): void {
        this.playing = false;
        this.cursor = 0;
        this.binding = undefined;
    }

    play(): void {
        if (!this.binding) throw Error('请先绑定时间轴场景');
        this.playing = true;
    }

    pause(): void { this.playing = false; }

    replay(): void {
        this.play();
        this.seek(0);
    }

    seek(frame: number): void {
        if (!this.binding) throw Error('请先绑定时间轴场景');
        const { data, profile, render } = this.binding;
        const sample = sampleTimeline(data, profile, frame);
        this.cursor = sample.frame;
        render(sample);
    }

    protected update(dt: number): void {
        if (this.playing && this.binding) this.seek(this.cursor + dt * this.binding.data.fps);
    }

    protected onDestroy(): void {
        this.unbind();
    }
}
