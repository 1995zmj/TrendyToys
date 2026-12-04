import { Graphics } from 'cc';
import { Palette } from '../GameConfig';
import { drawStar, hex } from './UiKit';

/** 金币图标 */
export function drawCoin(g: Graphics, x: number, y: number, r: number): void {
    g.fillColor = hex(Palette.butter);
    g.circle(x, y, r);
    g.fill();
    g.strokeColor = hex(Palette.ink);
    g.lineWidth = 3;
    g.circle(x, y, r);
    g.stroke();
    g.strokeColor = hex('#E0A32E');
    g.lineWidth = 2;
    g.circle(x, y, r * 0.66);
    g.stroke();
    g.fillColor = hex('#E0A32E');
    drawStar(g, x, y + 1, r * 0.42, r * 0.17, 4);
    g.fill();
}

/** 集齐图鉴的大笑脸 */
export function drawFace(g: Graphics): void {
    g.fillColor = hex(Palette.ink);
    g.circle(-24, 14, 7);
    g.fill();
    g.circle(24, 14, 7);
    g.fill();
    g.fillColor = hex(Palette.rose);
    g.circle(-48, -8, 10);
    g.fill();
    g.circle(48, -8, 10);
    g.fill();
    g.strokeColor = hex(Palette.ink);
    g.lineWidth = 5;
    g.moveTo(-16, -12);
    g.quadraticCurveTo(0, -28, 16, -12);
    g.stroke();
}
