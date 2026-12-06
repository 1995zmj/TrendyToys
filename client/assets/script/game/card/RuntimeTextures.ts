import { SpriteFrame, Texture2D } from 'cc';

/**
 * P0 卡片特效用的程序化纹理。
 *
 * 项目美术全部由 Graphics 运行时绘制，这里保持同样的约定：
 * 不引入 png，扫光/彩虹/星芒都在启动后生成一次。
 */

type PixelFn = (x: number, y: number, u: number, v: number) => [number, number, number, number];

function makeTexture(width: number, height: number, fn: PixelFn): Texture2D {
    const data = new Uint8Array(width * height * 4);
    for (let y = 0; y < height; y++) {
        for (let x = 0; x < width; x++) {
            const [r, g, b, a] = fn(x, y, (x + 0.5) / width, (y + 0.5) / height);
            const i = (y * width + x) * 4;
            data[i] = r;
            data[i + 1] = g;
            data[i + 2] = b;
            data[i + 3] = a;
        }
    }

    const tex = new Texture2D();
    tex.reset({ width, height, format: Texture2D.PixelFormat.RGBA8888 });
    tex.uploadData(data);
    tex.setFilters(Texture2D.Filter.LINEAR, Texture2D.Filter.LINEAR);
    tex.setWrapMode(Texture2D.WrapMode.CLAMP_TO_EDGE, Texture2D.WrapMode.CLAMP_TO_EDGE);
    return tex;
}

function toFrame(tex: Texture2D): SpriteFrame {
    const frame = new SpriteFrame();
    frame.texture = tex;
    return frame;
}

function clamp01(v: number): number {
    return v < 0 ? 0 : v > 1 ? 1 : v;
}

function hsvToRgb(h: number, s: number, v: number): [number, number, number] {
    const i = Math.floor(h * 6);
    const f = h * 6 - i;
    const p = v * (1 - s);
    const q = v * (1 - f * s);
    const t = v * (1 - (1 - f) * s);
    let r = 0;
    let g = 0;
    let b = 0;
    switch (i % 6) {
        case 0: r = v; g = t; b = p; break;
        case 1: r = q; g = v; b = p; break;
        case 2: r = p; g = v; b = t; break;
        case 3: r = p; g = q; b = v; break;
        case 4: r = t; g = p; b = v; break;
        default: r = v; g = p; b = q; break;
    }
    return [Math.round(r * 255), Math.round(g * 255), Math.round(b * 255)];
}

let _white: SpriteFrame | null = null;
let _glare: SpriteFrame | null = null;
let _rainbow: SpriteFrame | null = null;
let _star: SpriteFrame | null = null;
let _glow: SpriteFrame | null = null;
let _dot: SpriteFrame | null = null;
let _rays: SpriteFrame | null = null;
let _ring: SpriteFrame | null = null;

let _whiteInit = false;
let _glareInit = false;
let _rainbowInit = false;
let _starInit = false;
let _glowInit = false;
let _dotInit = false;
let _raysInit = false;
let _ringInit = false;

function safeFrame(name: string, create: () => Texture2D): SpriteFrame | null {
    try {
        return toFrame(create());
    } catch (err) {
        // 小游戏端纹理上传失败时不要让整个图鉴崩掉，把堆栈留在控制台。
        console.error(`[RuntimeTextures] ${name} 生成失败`, err);
        return null;
    }
}

/** 2×2 纯白：给自定义 Shader 的 Sprite 当占位贴图。 */
export function whiteFrame(): SpriteFrame | null {
    if (!_whiteInit) {
        _whiteInit = true;
        _white = safeFrame('white', () => makeTexture(2, 2, () => [255, 255, 255, 255]));
    }
    return _white;
}

/** 柔边竖向光带：旋转后当扫光用。 */
export function glareFrame(): SpriteFrame | null {
    if (!_glareInit) {
        _glareInit = true;
        _glare = safeFrame('glare', () => makeTexture(128, 128, (x, y, u) => {
            const d = (u - 0.5) * 14;
            const core = Math.exp(-d * d);
            const tail = Math.exp(-((u - 0.5) * 46) * ((u - 0.5) * 46));
            const edge = clamp01(Math.min(u, 1 - u) * 10);
            const alpha = clamp01((core * 0.7 + tail * 0.3) * edge);
            return [255, 255, 255, Math.round(alpha * 255)];
        }));
    }
    return _glare;
}

/** 横向彩虹带：简单模式下的镭射底光。 */
export function rainbowFrame(): SpriteFrame | null {
    if (!_rainbowInit) {
        _rainbowInit = true;
        _rainbow = safeFrame('rainbow', () => makeTexture(128, 64, (x, y, u, v) => {
            const [r, g, b] = hsvToRgb(u, 0.55, 1);
            const edge = clamp01(Math.min(v, 1 - v) * 8) * clamp01(Math.min(u, 1 - u) * 10);
            return [r, g, b, Math.round(edge * 210)];
        }));
    }
    return _rainbow;
}

/** 四角星芒 + 柔光核。 */
export function starFrame(): SpriteFrame | null {
    if (!_starInit) {
        _starInit = true;
        _star = safeFrame('star', () => makeTexture(64, 64, (x, y, u, v) => {
            const dx = u - 0.5;
            const dy = v - 0.5;
            const r = Math.sqrt(dx * dx + dy * dy) * 2;
            const angle = Math.atan2(dy, dx);
            const spike = Math.pow(Math.abs(Math.cos(angle * 2)), 10);
            const core = clamp01(1 - r / 0.18);
            const glow = clamp01(1 - r / 0.7);
            const alpha = clamp01(
                spike * clamp01(1 - r / 0.95) * 0.9 +
                core * core * 1.1 +
                glow * glow * 0.28
            );
            return [255, 252, 235, Math.round(alpha * 255)];
        }));
    }
    return _star;
}

/** 柔光圆斑：卡外发光 / 玩偶底光。 */
export function glowFrame(): SpriteFrame | null {
    if (!_glowInit) {
        _glowInit = true;
        _glow = safeFrame('glow', () => makeTexture(128, 128, (x, y, u, v) => {
            const dx = u - 0.5;
            const dy = v - 0.5;
            const r = Math.sqrt(dx * dx + dy * dy) * 2;
            const a = clamp01(1 - r);
            const alpha = a * a * a;
            return [255, 255, 255, Math.round(alpha * 255)];
        }));
    }
    return _glow;
}

/** 小光点：漂浮碎钻。 */
export function dotFrame(): SpriteFrame | null {
    if (!_dotInit) {
        _dotInit = true;
        _dot = safeFrame('dot', () => makeTexture(32, 32, (x, y, u, v) => {
            const dx = u - 0.5;
            const dy = v - 0.5;
            const r = Math.sqrt(dx * dx + dy * dy) * 2;
            const a = clamp01(1 - r);
            return [255, 255, 255, Math.round(a * a * 255)];
        }));
    }
    return _dot;
}

/** 柔边光环：详情页开卡时的冲击波。 */
export function ringFrame(): SpriteFrame | null {
    if (!_ringInit) {
        _ringInit = true;
        _ring = safeFrame('ring', () => makeTexture(128, 128, (x, y, u, v) => {
            const dx = u - 0.5;
            const dy = v - 0.5;
            const r = Math.sqrt(dx * dx + dy * dy) * 2;
            const d = (r - 0.72) / 0.1;
            const alpha = Math.exp(-d * d) * clamp01(1 - r * 0.35);
            return [255, 250, 230, Math.round(alpha * 255)];
        }));
    }
    return _ring;
}

/** 放射光芒：详情页稀有/隐藏卡背后的旋转光环。 */
export function raysFrame(): SpriteFrame | null {
    if (!_raysInit) {
        _raysInit = true;
        _rays = safeFrame('rays', () => makeTexture(128, 128, (x, y, u, v) => {
            const dx = u - 0.5;
            const dy = v - 0.5;
            const r = Math.sqrt(dx * dx + dy * dy) * 2;
            const angle = Math.atan2(dy, dx);
            const ray = Math.pow(Math.max(0, Math.cos(angle * 12)), 6);
            const fall = clamp01(1 - r);
            const alpha = clamp01((ray * 0.85 + 0.12) * fall * fall);
            return [255, 242, 196, Math.round(alpha * 255)];
        }));
    }
    return _rays;
}
