import type { TimelineProfile, TimelineSample } from 'db://timeline-runtime/index';

// 海澄的动作库、轨道范围和取景。时间与插值全部由通用运行时计算。
export const clipSeconds: Record<string, number> = {
    A_cut: 1, A_cut_idle: 2, B_cut_01: 32 / 30, B_cut_02: 26 / 30, B_cut_idle: 2, C_cut: 1, loop: 4,
};
export const clips: Record<string, string[]> = {
    captain: Object.keys(clipSeconds).filter(name => name !== 'B_cut_02'),
    funnel: ['', 'B_cut_02'],
};
const cameraLimits = [[-2000, 2000], [-1200, 3200], [180, 3200]];
const percent = [0, 100];
export const limits: Record<string, number[][]> = {
    landscape: cameraLimits, portrait: cameraLimits,
    clouds: [[-100, 100], [-150, 150]],
    ship: [[-100, 100], [-100, 100], [-50, 50]],
    flyby: [[-200, 200], [-200, 200], [1, 200], percent],
    light: [[-2000, 2000], [-1200, 3200], [0, 200], percent],
    mist: [percent], flash: [percent], particles: [percent, [0, 5]],
};

export const fleet: TimelineProfile = { id: 'char001004', fps: 60, clips, clipSeconds, limits };

// 节点顺序与背景图及景深一一对应。
export const clouds = [
    [3, -.35, .29, .44], [1, -.51, .50, .68], [2, .36, .26, .54], [7, -.19, -.31, .42],
    [5, .32, .03, .28], [11, .05, .42, .31], [8, .45, -.22, .58], [6, -.38, .05, .42],
    [4, .27, -.39, .56], [9, -.47, -.4, .57], [10, .48, .46, .33],
];

export function projectFleet(sample: TimelineSample, w: number, h: number) {
    const track = (id: string) => sample.values[id];
    const tall = h > w;
    const [cx, cy, width] = track(tall ? 'portrait' : 'landscape');
    const scale = Math.max(w / width, h / (tall ? 1920 : 1320));
    // 骨骼左边和下边原生截断，取景时把裁边留在画外。
    const camera = { scale, x: Math.min(722 * scale - w / 2, -cx * scale),
        y: Math.min(710 * scale - h / 2, -cy * scale) };
    const span = Math.max(w, h * .74);
    const sky = Math.max(w * 1.93, h * 1.18);
    const [wind, depth] = track('clouds');
    const [sx, sy, recoil] = track('ship');
    const [dx, dy, size, opacity] = track('flyby');
    const [lx, ly, intensity, spray] = track('light');
    const [alpha, radius] = track('particles');
    const shipX = -w * .5 + span * sx / 100, shipY = -h * .5 + span * sy / 100;
    const layer = (x: number, y: number, width: number, height = width, opacity = 1) =>
        ({ x, y, width, height, opacity });
    const cycle = sample.cycle;
    const layers = [
        layer(0, 0, sky, h * 1.16),
        ...clouds.map(([, x, y, size], i) => {
            const phase = i * 2.4 + cycle * Math.PI * 2;
            return layer(w * x + span * (.02 * Math.sin(phase) + wind / 100),
                h * (y - depth / 100 * (.10 + i * .017)) + span * .012 * Math.cos(phase), span * size);
        }),
        layer(w * (.31 + .04 * Math.sin(cycle * Math.PI * 2) + wind / 50), -h * (.12 + .0022 * depth), span * .95, span * .95, 175 / 255),
        layer(shipX + span * .14, shipY + span * (.12 - recoil / 100), span * .64),
        layer(shipX, shipY, span * .87),
        layer(w * dx / 100, h * dy / 100, span * size / 100, span * size / 100, opacity / 100),
    ];
    return {
        camera, layers, poses: [sample.poses.funnel, sample.poses.captain],
        mist: layer(0, 0, sky * 1.2, h * 1.45, track('mist')[0] / 100),
        flash: track('flash')[0] / 100,
        light: { x: lx * scale + camera.x, y: ly * scale + camera.y, scale,
            glow: intensity / 100, spray: spray / 100, alpha: alpha / 100, radius, cycle },
    };
}
