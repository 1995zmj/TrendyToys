// 在设计分辨率下用整数像素拼接，再整体缩放。分块分别缩放会露出背景细线。
function drawNineSlice(canvas, png, grid) {
    const ctx = canvas.getContext('2d');
    function segments(src, dst, start, end) {
        const tile = src - start - end;
        const span = dst - start - end;
        if (tile <= 0 || span <= 0) throw new Error('九宫格中段尺寸无效');
        const count = Math.max(1, Math.round(span / tile));
        const parts = [[0, start, 0, start]];
        for (let i = 0; i < count; i++) {
            const pos = Math.round(span * i / count);
            const next = Math.round(span * (i + 1) / count);
            parts.push([start, tile, start + pos, next - pos]);
        }
        parts.push([src - end, end, dst - end, end]);
        return parts;
    }
    const cols = segments(png.width, canvas.width, grid.left, grid.right);
    const rows = segments(png.height, canvas.height, grid.top, grid.bottom);
    ctx.clearRect(0, 0, canvas.width, canvas.height);
    for (const [sy,sh,dy,dh] of rows) {
        for (const [sx,sw,dx,dw] of cols) ctx.drawImage(png,sx,sy,sw,sh,dx,dy,dw,dh);
    }
}

if (typeof module !== 'undefined') module.exports = { drawNineSlice };
