const { createCanvas } = require('@napi-rs/canvas');

const padding = 16;

function panel(d, repeatY = false) {
    const { w, h } = d;
    const radius = Math.min(d.radius || 0, w/2, h/2);
    const canvas = createCanvas(Math.ceil(w) + padding*2, Math.ceil(h) + padding*2);
    const ctx = canvas.getContext('2d');
    ctx.translate(padding, padding);
    ctx.beginPath();
    ctx.roundRect(0, 0, w, h, radius);
    if (d.fill) {
        ctx.save();
        ctx.shadowColor = '#57250536';
        ctx.shadowOffsetY = 5;
        ctx.fillStyle = d.fill;
        ctx.fill();
        ctx.shadowColor = '#57250521';
        ctx.shadowOffsetY = 8;
        ctx.shadowBlur = 12;
        ctx.fill();
        ctx.restore();
        ctx.save();
        ctx.clip();
        const gloss = ctx.createLinearGradient(0, 0, 0, h);
        gloss.addColorStop(0, '#ffffff88');
        gloss.addColorStop(Math.min(0.3, 5/h), '#ffffff22');
        // 双向平铺时中段保持同色，避免每个重复块重新出现高光。
        if (repeatY) {
            gloss.addColorStop((h/2 - 9)/h, '#ffffff00');
            gloss.addColorStop((h/2 + 9)/h, '#ffffff00');
        } else gloss.addColorStop(0.58, '#ffffff00');
        gloss.addColorStop(1, '#8e44052a');
        ctx.fillStyle = gloss;
        ctx.fillRect(0, 0, w, h);
        ctx.strokeStyle = '#ffffff0c';
        ctx.lineWidth = 2;
        ctx.beginPath();
        for (let i = -h; i < w; i += 6) {
            ctx.moveTo(i, h);
            ctx.lineTo(i + h, 0);
        }
        ctx.stroke();
        ctx.restore();
    }
    if (d.stitch && Math.min(w,h) > 17) {
        ctx.beginPath();
        ctx.roundRect(8.5, 8.5, w-17, h-17, Math.max(0,radius-8.5));
        ctx.strokeStyle = d.stitch;
        ctx.lineWidth = 3;
        ctx.setLineDash([9, 9]);
        ctx.stroke();
    }
    return canvas.toBuffer('image/png');
}

function slice(atlas, index, compact, columns = 4, rows = 3) {
    const w = atlas.width / columns, h = atlas.height / rows;
    const canvas = createCanvas(compact ? 128 : w, compact ? 128 : h);
    canvas.getContext('2d').drawImage(atlas, (index%columns)*w, Math.floor(index/columns)*h, w, h, 0, 0, canvas.width, canvas.height);
    return canvas.toBuffer('image/png');
}

module.exports = { padding, panel, slice };
