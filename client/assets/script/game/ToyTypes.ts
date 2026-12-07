import { Graphics, Node, Sprite, SpriteFrame, UITransform, isValid } from 'cc';
import { oops } from '../../../extensions/oops-plugin-framework/assets/core/Oops';
import { TableCards } from '../config/TableCards';
import { CardTable } from './config/CardTable';
import { drawPolygon, drawRounded, drawStar, hex, makeNode } from './ui/UiKit';

export type Rarity = 'common' | 'uncommon' | 'rare' | 'secret';

export interface ToyType {
    id: string;
    name: string;
    rarity: Rarity;
    weight: number;
    /** game bundle 内的透明角色图，不含卡框。 */
    artwork?: string;
    draw: (g: Graphics) => void;
}

const INK = '#2B2A33';
const CREAM = '#FFF8EA';
const PINK = '#F7A8B8';

function outline(g: Graphics, color = INK, width = 3.5): void {
    g.strokeColor = hex(color);
    g.lineWidth = width;
    g.stroke();
}

function circle(g: Graphics, x: number, y: number, r: number, fill: string, stroke = true): void {
    g.fillColor = hex(fill);
    g.circle(x, y, r);
    g.fill();
    if (stroke) {
        g.circle(x, y, r);
        outline(g);
    }
}

function ellipse(
    g: Graphics,
    x: number,
    y: number,
    rx: number,
    ry: number,
    fill: string,
    stroke = true
): void {
    g.fillColor = hex(fill);
    g.ellipse(x, y, rx, ry);
    g.fill();
    if (stroke) {
        g.ellipse(x, y, rx, ry);
        outline(g);
    }
}

function poly(g: Graphics, points: number[][], fill: string, stroke = true): void {
    g.fillColor = hex(fill);
    drawPolygon(g, points);
    g.fill();
    if (stroke) {
        drawPolygon(g, points);
        outline(g);
    }
}

function shadow(g: Graphics): void {
    g.fillColor = hex('#2B2A33', 38);
    g.ellipse(0, -49, 34, 7);
    g.fill();
}

function face(g: Graphics, eyeY = 8, eyeGap = 15): void {
    circle(g, -eyeGap, eyeY, 5.4, INK, false);
    circle(g, eyeGap, eyeY, 5.4, INK, false);
    circle(g, -eyeGap + 1.8, eyeY + 2.2, 1.7, '#FFFFFF', false);
    circle(g, eyeGap + 1.8, eyeY + 2.2, 1.7, '#FFFFFF', false);
    g.fillColor = hex(PINK, 150);
    g.ellipse(-25, eyeY - 14, 7, 4.2);
    g.fill();
    g.ellipse(25, eyeY - 14, 7, 4.2);
    g.fill();
}

function smile(g: Graphics, y: number, w = 10): void {
    g.strokeColor = hex(INK);
    g.lineWidth = 2.6;
    g.moveTo(-w / 2, y);
    g.quadraticCurveTo(0, y - 7, w / 2, y);
    g.stroke();
}

const bear: ToyType = {
    id: 'bear',
    name: '可可熊',
    rarity: 'common',
    weight: 26,
    draw(g) {
        shadow(g);
        circle(g, -27, 30, 15, '#B97B4B');
        circle(g, 27, 30, 15, '#B97B4B');
        circle(g, -27, 30, 7, PINK, false);
        circle(g, 27, 30, 7, PINK, false);
        circle(g, 0, -2, 40, '#C98B5A');
        ellipse(g, 0, -12, 17, 13, CREAM);
        circle(g, 0, -7, 4.5, INK, false);
        face(g, 10, 15);
        smile(g, -11, 8);
    },
};

const rabbit: ToyType = {
    id: 'rabbit',
    name: '棉花兔',
    rarity: 'common',
    weight: 24,
    draw(g) {
        shadow(g);
        ellipse(g, -17, 38, 12, 28, '#FFF4F1');
        ellipse(g, 17, 38, 12, 28, '#FFF4F1');
        ellipse(g, -17, 38, 6, 20, PINK, false);
        ellipse(g, 17, 38, 6, 20, PINK, false);
        circle(g, 0, -4, 39, '#FFF4F1');
        face(g, 8, 14);
        poly(
            g,
            [
                [-5, -8],
                [5, -8],
                [0, -14],
            ],
            PINK,
            false
        );
        smile(g, -19, 7);
    },
};

const cat: ToyType = {
    id: 'cat',
    name: '橘子猫',
    rarity: 'common',
    weight: 22,
    draw(g) {
        shadow(g);
        poly(
            g,
            [
                [-34, 16],
                [-22, 50],
                [-6, 22],
            ],
            '#F4A259'
        );
        poly(
            g,
            [
                [34, 16],
                [22, 50],
                [6, 22],
            ],
            '#F4A259'
        );
        circle(g, 0, -4, 39, '#F4A259');
        // 额头条纹
        g.strokeColor = hex('#C7773A');
        g.lineWidth = 3;
        for (const x of [-9, 0, 9]) {
            g.moveTo(x, 33);
            g.lineTo(x, 24);
            g.stroke();
        }
        face(g, 8, 14);
        // 胡须
        g.strokeColor = hex(INK);
        g.lineWidth = 2;
        for (const side of [-1, 1]) {
            g.moveTo(side * 27, -10);
            g.lineTo(side * 45, -6);
            g.stroke();
            g.moveTo(side * 27, -14);
            g.lineTo(side * 44, -18);
            g.stroke();
        }
        smile(g, -19, 7);
    },
};

const penguin: ToyType = {
    id: 'penguin',
    name: '啵啵企鹅',
    rarity: 'common',
    weight: 20,
    draw(g) {
        shadow(g);
        ellipse(g, -34, -2, 10, 22, '#3D5A80');
        ellipse(g, 34, -2, 10, 22, '#3D5A80');
        ellipse(g, 0, -4, 37, 42, '#3D5A80');
        ellipse(g, 0, -11, 24, 30, CREAM, false);
        face(g, 12, 13);
        poly(
            g,
            [
                [-7, 0],
                [7, 0],
                [0, -9],
            ],
            '#F4A259',
            false
        );
        ellipse(g, -14, -45, 10, 5, '#F4A259');
        ellipse(g, 14, -45, 10, 5, '#F4A259');
    },
};

const dino: ToyType = {
    id: 'dino',
    name: '小恐龙',
    rarity: 'uncommon',
    weight: 12,
    draw(g) {
        shadow(g);
        poly(
            g,
            [
                [-26, 30],
                [-18, 54],
                [-2, 34],
            ],
            '#6DBE45'
        );
        poly(
            g,
            [
                [2, 36],
                [14, 58],
                [26, 34],
            ],
            '#6DBE45'
        );
        circle(g, 0, -4, 40, '#7CC957');
        ellipse(g, 0, -14, 24, 25, '#D9F2C4');
        face(g, 9, 15);
        circle(g, -9, -10, 2.2, '#5A9E3C', false);
        circle(g, 9, -10, 2.2, '#5A9E3C', false);
        smile(g, -21, 8);
    },
};

const unicorn: ToyType = {
    id: 'unicorn',
    name: '彩虹果冻马',
    rarity: 'rare',
    weight: 8,
    draw(g) {
        shadow(g);
        poly(
            g,
            [
                [-7, 33],
                [0, 57],
                [7, 33],
            ],
            '#FFD166'
        );
        g.strokeColor = hex(INK);
        g.lineWidth = 2.4;
        for (let i = 0; i < 3; i++) {
            g.moveTo(-4 + i * 0.5, 40 + i * 5);
            g.lineTo(4 - i * 0.8, 38 + i * 5);
            g.stroke();
        }
        circle(g, -26, 28, 12, '#FFE3EC');
        circle(g, 26, 28, 12, '#FFE3EC');
        circle(g, 0, -4, 40, '#FFE3EC');
        // 鬃毛
        circle(g, -34, 14, 11, '#4ECDC4', false);
        circle(g, -37, -2, 11, '#FF6B5E', false);
        circle(g, -35, -18, 10, '#FFD166', false);
        face(g, 9, 15);
        smile(g, -19, 8);
        // 星星装饰
        g.fillColor = hex('#FFFFFF', 235);
        drawStar(g, 27, 42, 6, 2.6, 5);
        g.fill();
    },
};

const star: ToyType = {
    id: 'star',
    name: '星星糖',
    rarity: 'uncommon',
    weight: 10,
    draw(g) {
        shadow(g);
        g.fillColor = hex('#FFD166');
        drawStar(g, 0, 3, 46, 21, 5, 0);
        g.fill();
        g.strokeColor = hex(INK);
        g.lineWidth = 3.5;
        drawStar(g, 0, 3, 46, 21, 5, 0);
        g.stroke();
        circle(g, -13, 10, 5, INK, false);
        circle(g, 13, 10, 5, INK, false);
        circle(g, -11.2, 12, 1.6, '#FFFFFF', false);
        circle(g, 14.8, 12, 1.6, '#FFFFFF', false);
        g.fillColor = hex(PINK, 160);
        g.ellipse(-24, -4, 7, 4);
        g.fill();
        g.ellipse(24, -4, 7, 4);
        g.fill();
        smile(g, -8, 9);
    },
};

const secret: ToyType = {
    id: 'secret',
    name: '黄金限定熊',
    rarity: 'secret',
    weight: 3,
    draw(g) {
        shadow(g);
        poly(
            g,
            [
                [-20, 38],
                [-20, 56],
                [-8, 47],
                [0, 60],
                [8, 47],
                [20, 56],
                [20, 38],
            ],
            '#FFD166'
        );
        circle(g, -27, 28, 14, '#E8B64C');
        circle(g, 27, 28, 14, '#E8B64C');
        circle(g, 0, -4, 40, '#F2C14E');
        circle(g, -27, 28, 6.5, PINK, false);
        circle(g, 27, 28, 6.5, PINK, false);
        face(g, 8, 15);
        smile(g, -18, 8);
        // 闪光
        for (const [x, y, r] of [
            [-44, 20, 5],
            [45, 4, 4],
            [-38, -28, 3.5],
        ]) {
            g.fillColor = hex('#FFFFFF', 230);
            drawStar(g, x, y, r, r * 0.35, 4);
            g.fill();
        }
    },
};

const flowerBunny: ToyType = {
    id: 'flower-bunny',
    name: '花眠兔',
    rarity: 'rare',
    weight: 8,
    artwork: 'art/toys/flower-bunny/spriteFrame',
    draw: rabbit.draw,
};

/** 内置兜底卡池：配表未加载时仍能进游戏。 */
const CLASSIC_TOY_TYPES: ToyType[] = [bear, rabbit, cat, penguin, dino, star, unicorn, secret, flowerBunny];

/** 当前玩法使用的卡池，由 initToyTypes() 按配表原地重建。 */
export const TOY_TYPES: ToyType[] = [...CLASSIC_TOY_TYPES];

/** 默认卡池套装。 */
export const DEFAULT_CARD_SET = 'winter-01';

export const RARITY_LABEL: Record<Rarity, string> = {
    common: '普通',
    uncommon: '稀有',
    rare: '珍藏',
    secret: '隐藏',
};

export const RARITY_COLOR: Record<Rarity, string> = {
    common: '#E6E4EA',
    uncommon: '#CFF3EF',
    rare: '#FFD8D3',
    secret: '#FFEDB8',
};

/**
 * 客户端本地抽卡权重。
 * 只用于单机表现的随机抽取；正式发奖仍以服务端配置为准。
 */
const RARITY_WEIGHT: Record<Rarity, number> = {
    common: 10,
    uncommon: 4,
    rare: 2,
    secret: 1,
};

/** 老卡的内置绘制函数；新卡没有绘制函数时用占位卡面。 */
const DRAWERS: Record<string, (g: Graphics) => void> = {
    bear: bear.draw,
    rabbit: rabbit.draw,
    cat: cat.draw,
    penguin: penguin.draw,
    dino: dino.draw,
    star: star.draw,
    unicorn: unicorn.draw,
    secret: secret.draw,
    'flower-bunny': rabbit.draw,
};

function normalizeRarity(value: string): Rarity {
    return value === 'common' || value === 'uncommon' || value === 'rare' || value === 'secret'
        ? value
        : 'common';
}

function makeFallbackDraw(rarity: Rarity): (g: Graphics) => void {
    return (g) => {
        shadow(g);
        drawRounded(g, -48, -56, 96, 112, 18, hex(RARITY_COLOR[rarity]), hex(INK), 3.5);
        g.fillColor = hex('#FFFFFF', 230);
        drawStar(g, 0, 2, 26, 12, 5, 0);
        g.fill();
    };
}

function toToyType(row: TableCards): ToyType {
    const rarity = normalizeRarity(row.rarity);
    const artwork = row.art && row.art.trim() ? row.art.trim() : undefined;
    return {
        id: row.id,
        name: row.name,
        rarity,
        weight: RARITY_WEIGHT[rarity],
        artwork,
        draw: DRAWERS[row.id] ?? makeFallbackDraw(rarity),
    };
}

/**
 * 用配表重建当前卡池。默认使用 winter-01。
 * 表为空时保留内置的 classic 9 张，保证单机流程不中断。
 */
export function initToyTypes(setId: string = DEFAULT_CARD_SET): void {
    const rows = CardTable.enabled(setId);
    if (!rows.length) {
        TOY_TYPES.length = 0;
        TOY_TYPES.push(...CLASSIC_TOY_TYPES);
        console.warn(`[ToyTypes] 卡牌表 ${setId} 为空，回退到内置卡池`);
        return;
    }
    TOY_TYPES.length = 0;
    TOY_TYPES.push(...rows.map(toToyType));
}

export function getToyType(id: string): ToyType {
    return TOY_TYPES.find((t) => t.id === id) ?? TOY_TYPES[0] ?? CLASSIC_TOY_TYPES[0];
}

export function pickRandomToyType(): ToyType {
    if (!TOY_TYPES.length) {
        return CLASSIC_TOY_TYPES[0];
    }
    const total = TOY_TYPES.reduce((sum, t) => sum + t.weight, 0);
    let roll = Math.random() * total;
    for (const type of TOY_TYPES) {
        roll -= type.weight;
        if (roll <= 0) {
            return type;
        }
    }
    return TOY_TYPES[0];
}

export function createToyNode(type: ToyType, parent: Node, scale = 1): Node {
    const node = makeNode(`toy-${type.id}`, parent, 120, 130);
    node.setScale(scale, scale, 1);
    const g = node.addComponent(Graphics);
    type.draw(g);
    if (type.artwork) {
        // 保留占位图直至加载完成；节点可能已随弹窗关闭而销毁。
        void oops.res.load<SpriteFrame>(type.artwork, SpriteFrame).then((frame) => {
            if (!frame || !isValid(node, true)) return;
            const image = makeNode('artwork', node, 120, 130);
            const sprite = image.addComponent(Sprite);
            sprite.spriteFrame = frame;
            sprite.sizeMode = Sprite.SizeMode.CUSTOM;
            const size = frame.originalSize;
            const fit = Math.min(120 / size.width, 130 / size.height);
            image.getComponent(UITransform)!.setContentSize(size.width * fit, size.height * fit);
            g.enabled = false;
        }).catch((err) => console.warn(`[ToyArt] ${type.id} 图片加载失败`, err));
    }
    return node;
}
