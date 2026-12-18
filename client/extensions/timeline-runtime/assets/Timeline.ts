// 纯数据采样，Creator 和时间轴预览共用。帧号从 0 开始，插值方式保存在区间左端。
export interface Key {
    frame: number;
    clip?: string;
    fit?: boolean;
    ease?: string;
    values?: number[];
}

export interface Timeline {
    fps: number;
    duration: number;
    loopStart: number;
    tracks: Record<string, Key[]>;
}

export interface Pose { clip: string; time: number }

export const easing = ['linear', 'smooth', 'in', 'out', 'hold'];

export interface TimelineProfile {
    id: string;
    fps: number;
    clips: Record<string, string[]>;
    clipSeconds: Record<string, number>;
    limits: Record<string, number[][]>;
}

export interface TimelineAsset extends Timeline {
    version: number;
    profile: string;
}

export interface TimelineSample {
    frame: number;
    cycle: number;
    values: Record<string, number[]>;
    poses: Record<string, Pose | null>;
}

export const timelineVersion = 1;

export function validateAsset(data: TimelineAsset, profile: TimelineProfile): void {
    if (!data || data.version !== timelineVersion || data.profile !== profile.id) {
        throw Error('时间轴版本或场景类型不匹配，请重新导出 ' + profile.id);
    }
    validateTracks(data, profile);
}

export function validateTracks(data: Timeline, profile: TimelineProfile): void {
    const { clips, limits, fps, clipSeconds } = profile;
    if (!profile.id || !Number.isFinite(fps) || fps <= 0 || !clips || !limits || !clipSeconds) {
        throw Error('时间轴轨道配置不完整');
    }
    if (!data || data.fps !== fps || !Number.isSafeInteger(data.duration) ||
        !Number.isInteger(data.loopStart) || data.loopStart < 0 || data.loopStart >= data.duration) {
        throw Error('时间轴须为 ' + fps + ' FPS，循环起点必须在片长内');
    }
    const ids = [...Object.keys(clips), ...Object.keys(limits)];
    if (new Set(ids).size !== ids.length) throw Error('数值轨道和动作轨道不能重名');
    if (!data.tracks || Array.isArray(data.tracks) || Object.keys(data.tracks).length !== ids.length) {
        throw Error('轨道数量不匹配');
    }
    for (const id of ids) {
        const isClip = Object.prototype.hasOwnProperty.call(clips, id);
        if (isClip) {
            if (!Array.isArray(clips[id]) || clips[id].some(name => typeof name !== 'string' ||
                (name !== '' && (!Number.isFinite(clipSeconds[name]) || clipSeconds[name] <= 0)))) {
                throw Error(id + ' 动作名称或时长无效');
            }
        } else if (!Array.isArray(limits[id]) || !limits[id].length || limits[id].some(range =>
            !Array.isArray(range) || range.length !== 2 || !range.every(Number.isFinite) || range[0] > range[1])) {
            throw Error(id + ' 数值范围无效');
        }
        const keys = data.tracks[id];
        if (!Array.isArray(keys) || keys[0]?.frame !== 0) throw Error(id + ' 缺少第 0 帧');
        let prev = -1;
        for (const key of keys) {
            if (!Number.isInteger(key?.frame) || key.frame <= prev || key.frame >= data.duration) {
                throw Error(id + ' 帧号重复、乱序或越界');
            }
            prev = key.frame;
            if (isClip) {
                if (typeof key.clip !== 'string' || clips[id].indexOf(key.clip) < 0 ||
                    key.values !== undefined || key.ease !== undefined || (key.fit !== undefined && typeof key.fit !== 'boolean')) {
                    throw Error(id + ' 动作或播放方式无效');
                }
            } else if (key.clip !== undefined || key.fit !== undefined || easing.indexOf(key.ease!) < 0 || !Array.isArray(key.values) ||
                key.values.length !== limits[id].length || !key.values.every((v, i) =>
                    Number.isFinite(v) && v >= limits[id][i][0] && v <= limits[id][i][1])) {
                throw Error(id + ' 第 ' + key.frame + ' 帧的参数或插值无效');
            }
        }
    }
}

export function timelineFrame(data: Timeline, frame: number): number {
    if (!Number.isFinite(frame)) throw Error('无效的时间轴帧号');
    // 累加 1/60 时消除交接帧附近的浮点误差，保留正常的亚帧采样。
    if (Math.abs(frame - Math.round(frame)) < 1e-7) frame = Math.round(frame);
    const start = data.loopStart;
    return frame < data.duration ? Math.max(0, frame) : start + (frame - start) % (data.duration - start);
}

export function keyIndex(keys: Key[], frame: number): number {
    let lo = 0, hi = keys.length;
    while (lo + 1 < hi) {
        const mid = (lo + hi) >> 1;
        if (keys[mid].frame > frame) hi = mid;
        else lo = mid;
    }
    return lo;
}

export function valuesAt(data: Timeline, id: string, frame: number): number[] {
    const keys = data.tracks[id], i = keyIndex(keys, frame);
    const a = keys[i], b = keys[i + 1];
    if (a.frame === frame || a.ease === 'hold' || (!b && a.frame <= data.loopStart)) return a.values!.slice();
    // 循环段的末尾虚拟出与起点相同的值，使待机镜头和景物连续。
    const end = b ? b.values! : valuesAt(data, id, data.loopStart);
    const t = (frame - a.frame) / ((b?.frame ?? data.duration) - a.frame);
    const k = a.ease === 'smooth' ? t * t * (3 - 2 * t) : a.ease === 'in' ? t * t :
        a.ease === 'out' ? t * (2 - t) : t;
    return a.values!.map((v, j) => v + (end[j] - v) * k);
}

// 默认按原速播放并保持末帧。选择 fit 时将整个动作缩放到两帧之间。空动作表示隐藏。
function poseAt(data: Timeline, id: string, frame: number, profile: TimelineProfile): Pose | null {
    const keys = data.tracks[id], i = keyIndex(keys, frame);
    const { clip, frame: start } = keys[i];
    if (!clip) return null;
    const end = keys[i + 1]?.frame ?? data.duration;
    const seconds = profile.clipSeconds[clip];
    return { clip, time: keys[i].fit ? (frame - start) / (end - start) * seconds :
        Math.min(seconds, (frame - start) / data.fps) };
}

// 只对指定帧求值，重播和倒拖均无需重建动作队列。
export function sampleTimeline(data: Timeline, profile: TimelineProfile, frame: number): TimelineSample {
    const f = timelineFrame(data, frame);
    const values: TimelineSample['values'] = Object.create(null);
    const poses: TimelineSample['poses'] = Object.create(null);
    for (const id of Object.keys(profile.limits)) values[id] = valuesAt(data, id, f);
    for (const id of Object.keys(profile.clips)) poses[id] = poseAt(data, id, f, profile);
    return { frame: f, cycle: f / (data.duration - data.loopStart), values, poses };
}
