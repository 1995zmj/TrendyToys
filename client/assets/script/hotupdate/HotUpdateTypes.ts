/** 热更新协议版本；客户端只认识自己支持的版本。 */
export const HOT_UPDATE_PROTOCOL = 1;

/** resources/config.json 中每个环境下的 hotUpdate 配置。 */
export interface HotUpdateConfig {
    /** 总开关；关闭后直接加载本地资源包。 */
    enabled?: boolean;
    /** version.json 地址；为空时视为未配置，直接加载本地资源包。 */
    versionUrl?: string;
    /** 单次请求超时（毫秒）。 */
    timeout?: number;
    /** 失败重试次数。 */
    retry?: number;
    /** 可热更的资源包名，默认 game。 */
    bundle?: string;
}

/** version.json 中单个资源包的版本信息。 */
export interface GameVersionInfo {
    /** 构建产物 config.<hash>.json 的 hash，作为 loadBundle 的 version。 */
    version: string;
    /**
     * 远程包目录，例如 https://cdn.example.com/trendytoys/remote/game/
     * 用于加载前校验 config.<version>.json 是否真的存在，避免引擎在下载失败时
     * 静默回退到主包里写死的旧 bundleVers。
     */
    baseUrl?: string;
    /** 加载该资源包要求的最低客户端版本。 */
    minClientVersion?: string;
    /** 可选：资源包大小，用于提示。 */
    size?: number;
}

/** 原生 AssetsManager 使用；Web / 小游戏忽略。 */
export interface NativeManifestInfo {
    projectManifest?: string;
    versionManifest?: string;
}

/** CDN 根目录下的版本文件。 */
export interface VersionManifest {
    /** 协议版本；大于客户端支持版本时忽略更新。 */
    protocol?: number;
    /** 资源热更总开关。 */
    enabled?: boolean;
    /** 当前正式包版本，仅用于展示和排障。 */
    appVersion?: string;
    /** 低于此版本的客户端不允许进入。 */
    minClientVersion?: string;
    /** 版本过低时的提示文案。 */
    message?: string;
    /** 可热更资源包。 */
    game?: GameVersionInfo;
    /** 原生代码热更 manifest。 */
    native?: NativeManifestInfo;
}

/** 单次启动的结果。失败原因决定重试提示。 */
export type HotUpdateOutcome = 'ok' | 'resource' | 'tables' | 'login' | 'package';

/** 新版本确认弹窗的展示信息。 */
export interface HotUpdatePromptInfo {
    /** 目标资源版本。 */
    version: string;
    /** 可选：资源大小（字节），用于提示玩家下载量。 */
    size?: number;
}

/** 热更启动页需要实现的最小接口，便于管理器与 UI 解耦。 */
export interface IHotUpdateView {
    /** 没有可测进度时，显示当前阶段和可选提示。 */
    setText(text: string, hint?: string): void;
    /** 设置进度与状态文字，ratio 范围 0~1。 */
    setProgress(ratio: number, text?: string): void;
    /** 显示失败信息与重试按钮。 */
    setRetry(text: string, reason?: 'resource' | 'package' | 'login'): void;
    /** 回到初始状态（隐藏重试、清空进度）。 */
    reset(): void;
    /** 等待玩家点击重试。 */
    waitRetry(): Promise<void>;
    /**
     * 发现新版本时弹窗确认；返回的 Promise 在玩家点击“立即更新”后 resolve。
     * 只有玩家确认后管理器才会开始下载。
     */
    confirmUpdate(info: HotUpdatePromptInfo): Promise<void>;
}

/** version 会拼进 URL，只允许安全字符。 */
export function isValidBundleVersion(version: unknown): version is string {
    return typeof version === 'string' && /^[0-9A-Za-z._-]{1,64}$/.test(version);
}

/** 比较 a 与 b：a < b 返回 -1，相等返回 0，a > b 返回 1。只比较数字段。 */
export function compareVersion(a: string | undefined, b: string | undefined): number {
    const pa = String(a ?? '0').split('.').map((s) => parseInt(s, 10) || 0);
    const pb = String(b ?? '0').split('.').map((s) => parseInt(s, 10) || 0);
    const count = Math.max(pa.length, pb.length);
    for (let i = 0; i < count; i++) {
        const x = pa[i] ?? 0;
        const y = pb[i] ?? 0;
        if (x !== y) {
            return x < y ? -1 : 1;
        }
    }
    return 0;
}
