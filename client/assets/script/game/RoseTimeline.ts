import type { TimelineProfile, TimelineSample } from 'db://timeline-runtime/index';

// 白蔷誓约。时间来自过场骨骼的 30 FPS 动作，镜头与景物使用 60 FPS 时间轴。
export const clipSeconds: Record<string, number> = { cut_A: 145 / 30, cut_B: 183 / 30, loop: 4, loop_2: 183 / 30 };
export const clips: Record<string, string[]> = { actor: ['', ...Object.keys(clipSeconds)] };
const camera = [[-4500, 4500], [-4500, 4500], [180, 9000]];
const offset = [-100, 100], percent = [0, 100];
export const limits: Record<string, number[][]> = {
    landscape: camera, portrait: camera,
    room: [percent, offset, offset, [100, 200]],
    rose: [offset, offset, [0, 180], [-720, 720], percent],
    petals: [offset, [-10, 10], percent],
    light: [offset, offset, percent],
    sparkles: [percent, [0, 4]],
    veil: [percent],
};
export const rose: TimelineProfile = { id: 'char000708', fps: 60, clips, clipSeconds, limits };

const tau = 2 * Math.PI;
const fract = (x: number) => x - Math.floor(x);
const clamp = (x: number, limit: number) => Math.max(-limit, Math.min(limit, x));

// 整个投影由当前帧决定。风向、花瓣翻转和光点相位都可倒拖，循环末尾与起点同相。
export function projectRose(sample: TimelineSample, w: number, h: number) {
    const { values, cycle } = sample;
    const tall = h > w;
    const [cx, cy, width] = values[tall ? 'portrait' : 'landscape'];
    // 宽度以编辑器画幅为准。横屏向两侧扩景，长竖屏把额外空间留给上方的帷幔。
    const aspect = tall ? 750 / 1334 : 1280 / 720;
    const scale = (tall ? Math.min(w, h * aspect) : h * aspect) / width;
    const lowerEdge = cy - width / aspect / 2;
    // 原画在正面小腿和侧面大腿处有直切边。抬脚时减弱底部阴影，给动作留出空间。
    const pose = sample.poses.actor;
    const lifted = pose?.clip === 'cut_A' ? Math.max(0, Math.min(1, (pose.time - 2.85) / .3)) : 0;
    const shadow = h * (pose?.clip === 'cut_B' ? .145 : .1);
    const [mix, dx, dy, zoom] = values.room;
    const span = Math.max(w, h), short = Math.min(w, h);
    const side = span * zoom / 100;
    const room = { x: clamp(w * dx / 100, (side - w) / 2), y: clamp(h * dy / 100, (side - h) / 2),
        width: side, height: side, angle: 0, opacity: 1 };
    const [rx, ry, size, angle, opacity] = values.rose;
    const bloom = span * size / 100;
    const [wind, phase, strength] = values.petals;
    const [lx, ly, light] = values.light;
    const [alpha, radius] = values.sparkles;
    const petals = Array.from({ length: 16 }, (_, i) => {
        const near = i >= 10;
        const p = fract(cycle * (i % 3 === 0 ? 2 : 1) + phase + i * .618034);
        const wave = tau * (p + i * .283);
        const x = fract(.19 + i * .382 + .095 * Math.sin(wave) + wind * (p - .5) / 100) - .5;
        const y = .61 - 1.22 * p + .035 * Math.sin(wave * 2);
        const edge = Math.min(1, (.5 - Math.abs(x)) * 18, p * 12, (1 - p) * 12);
        const diameter = short * (near ? .049 : .019) * (.74 + .18 * (i % 5));
        // 近景花瓣掠过画幅中央时淡出，保持眼神清晰。
        const mask = near ? Math.min(1, Math.max(0, (Math.hypot(x, y) - .14) * 6)) : .68;
        return { x: w * x, y: h * y, width: diameter,
            height: diameter * .82 * (.16 + .84 * Math.abs(Math.cos(wave * 2))),
            angle: 360 * p + 54 * Math.sin(wave) + 137 * i, opacity: edge * mask * strength / 100 };
    });
    const stars = Array.from({ length: 26 }, (_, i) => {
        const p = fract(cycle + .718 * i);
        const pulse = Math.sin(p * Math.PI) ** 3 * (.54 + .46 * Math.cos(tau * (2 * p + i * .313)));
        const x = .465 * Math.sin(2.4 * i + .12 * Math.cos(p * tau));
        const y = .48 - .96 * p;
        const r = short * (.002 + .0016 * (i % 4)) * pulse * radius;
        return { x: x * w, y: y * h, radius: r * Math.min(1, 4 * Math.hypot(x, y)) };
    });
    return {
        camera: { x: -cx * scale, y: -h / 2 - lowerEdge * scale, scale }, poses: [pose],
        shadow: { x: 0, y: (shadow - h) / 2, width: shadow, height: w + 2, angle: 90, opacity: .98 - .85 * lifted },
        room, pillow: { ...room, opacity: mix / 100 },
        flower: { x: rx * w / 100, y: ry * h / 100, width: bloom, height: bloom * 164 / 211,
            angle, opacity: opacity / 100 },
        petals, stars, starAlpha: alpha / 100, veil: values.veil[0] / 100,
        glow: { x: w * lx / 100, y: h * ly / 100, radius: span * .52, alpha: light / 100 },
    };
}
