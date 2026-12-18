import { clouds, sampleScene, query, sceneId } from './scene.js';
import { loadSpine } from './spine.js';

// 与 FleetScene 预制体的叠放顺序一致。最后一张是放在角色和光效前方的雾。
const rose = sceneId === 'char000708';
const suffixes = rose ? ['01', '02', 'flower', 'flower_02'] :
    ['2', ...clouds.map(([i]) => '2-' + i), '3', '1', '1-1', '4', '3-1'];

async function loadLayer(suffix) {
    const url = '/art/' + sceneId + (rose ? '_bg_' : ' back') + suffix + '.png' + query;
    const response = await fetch(url);
    if (!response.ok) throw new Error('无法加载 ' + url);
    const blob = await response.blob();
    // 与 Creator 的 SpriteFrame 自动裁边保持一致。
    if (suffix === 'flower') return createImageBitmap(blob, 23, 46, 211, 164);
    if (suffix === 'flower_02') return createImageBitmap(blob, 8, 11, 50, 41);
    return createImageBitmap(blob);
}

function layer(ctx, image, { x, y, width, height, opacity }) {
    if (opacity <= 0) return;
    ctx.globalAlpha = Math.round(255 * opacity) / 255;
    ctx.drawImage(image, x - width / 2, -y - height / 2, width, height);
}

// 光晕、喷射光线和飞屑使用 FleetScene.effects 的局部坐标和相位。
function effects(ctx, { x, y, scale, glow, spray, alpha, radius, cycle }) {
    ctx.save();
    ctx.scale(1, -1);
    if (glow > 0) {
        ctx.fillStyle = '#a6f3ff';
        ctx.globalAlpha = Math.round(34 * glow) / 255;
        for (let i = 1; i <= 6; i++) {
            ctx.beginPath();
            ctx.arc(x, y, scale * (12 + i * 12) * glow, 0, 2 * Math.PI);
            ctx.fill();
        }
        ctx.strokeStyle = '#ebffff';
        ctx.globalAlpha = Math.min(255, Math.round(214 * glow)) / 255;
        ctx.lineWidth = 1.8;
        ctx.beginPath();
        const length = 5 + 100 * spray;
        for (let i = 0; i < 28; i++) {
            const a = i * 2.4, r = ((cycle * 6 + i * .37) % 1) * 330;
            const dx = Math.cos(a) * scale, dy = Math.sin(a) * scale;
            ctx.moveTo(x + dx * r, y + dy * r);
            ctx.lineTo(x + dx * (r + 9) + length * .57, y + dy * (r + 9) + length * .82);
        }
        ctx.stroke();
    }
    ctx.fillStyle = '#ffffff';
    ctx.globalAlpha = Math.round(255 * alpha) / 255;
    ctx.beginPath();
    for (let i = 0; i < 34; i++) {
        const p = (cycle * (1 + i % 2) + i * .618) % 1;
        const u = ((i * .381 + p * .25) % 1 - .5) * ctx.canvas.width;
        const v = (p - .5) * ctx.canvas.height;
        const r = (1.3 + i % 5) * Math.sin(p * Math.PI) ** 4 * radius;
        ctx.moveTo(u - r, v);
        ctx.lineTo(u, v + r * .39);
        ctx.lineTo(u + r, v);
        ctx.lineTo(u, v - r * .39);
        ctx.closePath();
    }
    ctx.fill();
    ctx.restore();
}

function drawRose(ctx, images, spine, shot, w, h) {
    const [room, pillow, flower, petal] = images;
    const place = (image, p) => {
        ctx.save();
        ctx.translate(p.x, -p.y);
        ctx.rotate(-p.angle * Math.PI / 180);
        ctx.globalAlpha = Math.round(255 * p.opacity) / 255;
        ctx.drawImage(image, -p.width / 2, -p.height / 2, p.width, p.height);
        ctx.restore();
    };
    layer(ctx, room, shot.room);
    layer(ctx, pillow, shot.pillow);
    shot.petals.slice(0, 10).forEach(p => place(petal, p));
    ctx.globalAlpha = 1;
    ctx.drawImage(spine.canvas, -w / 2, -h / 2);
    const { x, y, radius, alpha } = shot.glow;
    ctx.fillStyle = '#ffe0ee';
    ctx.globalAlpha = Math.round(7 * alpha) / 255;
    for (let i = 1; i <= 24; i++) {
        ctx.beginPath();
        ctx.arc(x, -y, radius * (i / 24) ** 1.3, 0, Math.PI * 2);
        ctx.fill();
    }
    const shade = ctx.createLinearGradient(0, h / 2, 0, h / 2 - shot.shadow.width);
    shade.addColorStop(0, '#251232');
    shade.addColorStop(1, '#25123200');
    ctx.globalAlpha = shot.shadow.opacity;
    ctx.fillStyle = shade;
    ctx.fillRect(-w / 2, h / 2 - shot.shadow.width, w, shot.shadow.width);
    place(flower, shot.flower);
    shot.petals.slice(10).forEach(p => place(petal, p));
    ctx.fillStyle = '#fff5ea';
    ctx.globalAlpha = Math.round(255 * shot.starAlpha) / 255;
    ctx.beginPath();
    for (const { x: u, y: v, radius: r } of shot.stars) {
        if (r < .25) continue;
        ctx.moveTo(u, -v - 1.5 * r);
        ctx.lineTo(u + .2 * r, -v - .22 * r);
        ctx.lineTo(u + r, -v);
        ctx.lineTo(u + .2 * r, -v + .22 * r);
        ctx.lineTo(u, -v + 1.5 * r);
        ctx.lineTo(u - .2 * r, -v + .22 * r);
        ctx.lineTo(u - r, -v);
        ctx.lineTo(u - .2 * r, -v - .22 * r);
        ctx.closePath();
    }
    ctx.fill();
    ctx.globalAlpha = Math.round(255 * shot.veil) / 255;
    ctx.fillStyle = '#ffedf9';
    ctx.fillRect(-w / 2, -h / 2, w, h);
}

export async function createPreview(canvas) {
    const ctx = canvas.getContext('2d', { alpha: false });
    const [spine, images] = await Promise.all([loadSpine(), Promise.all(suffixes.map(loadLayer))]);

    function draw(data, frame, portrait) {
        const w = portrait ? 750 : 1280, h = portrait ? 1334 : 720;
        if (canvas.width !== w) canvas.width = w;
        if (canvas.height !== h) canvas.height = h;
        const shot = sampleScene(data, frame, w, h);
        spine.draw(w, h, shot.camera, shot.poses);
        ctx.setTransform(1, 0, 0, 1, w / 2, h / 2);
        ctx.globalAlpha = 1;
        if (rose) return drawRose(ctx, images, spine, shot, w, h);
        ctx.fillStyle = '#468bc4';
        ctx.fillRect(-w / 2, -h / 2, w, h);
        shot.layers.forEach((p, i) => layer(ctx, images[i], p));
        ctx.globalAlpha = 1;
        ctx.drawImage(spine.canvas, -w / 2, -h / 2);
        effects(ctx, shot.light);
        layer(ctx, images.at(-1), shot.mist);
        ctx.globalAlpha = Math.round(255 * shot.flash) / 255;
        ctx.fillStyle = '#e6fbff';
        ctx.fillRect(-w / 2, -h / 2, w, h);
    }

    function dispose() {
        spine.dispose();
        for (const image of images) image.close();
    }
    return { draw, dispose };
}
