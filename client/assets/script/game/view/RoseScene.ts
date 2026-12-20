import { _decorator, Graphics, Node, sp, Sprite, UITransform } from 'cc';
import { applySpinePose } from 'db://timeline-runtime/index';
import { projectRose, rose } from '../RoseTimeline';
import { hex } from '../ui/UiKit';
import { componentAt, requireNode } from '../ui/ViewNodes';
import { WishTimelineScene } from './WishTimelineScene';

const { ccclass } = _decorator;
type Shot = ReturnType<typeof projectRose>;

/** 白蔷誓约的场景层级。画面坐标和效果相位与编辑器共用。 */
@ccclass('RoseScene')
export class RoseScene extends WishTimelineScene {
    protected bindScene(): void {
        const at = (path: string) => requireNode(this.node, path);
        const camera = at('Camera');
        const actor = componentAt(camera, 'Actor', sp.Skeleton);
        const moon = at('Moonlight').addComponent(Graphics);
        const stars = at('Stars').addComponent(Graphics);
        const veil = componentAt(this.node, 'Flash', Sprite);
        const room = this.layer(at('Room')), pillow = this.layer(at('Pillow')), flower = this.layer(at('Rose'));
        const shadow = this.layer(at('Shadow'), '#251232');
        const petals = ['Far', 'Near'].flatMap(id => at(id).children.map(node => this.layer(node)));
        const data = this.player.bind(rose, sample => {
            if (!this.w || !this.h) return;
            const shot = projectRose(sample, this.w, this.h);
            const { scale, x, y } = shot.camera;
            camera.setPosition(x, y);
            camera.setScale(scale, scale, 1);
            applySpinePose(actor, shot.poses[0]);
            room(shot.room);
            pillow(shot.pillow);
            shadow(shot.shadow);
            flower(shot.flower);
            petals.forEach((place, i) => place(shot.petals[i]));
            this.effects(moon, stars, shot);
            veil.color = hex('#ffedf9', Math.round(255 * shot.veil));
        });
        for (const { clip } of data.tracks.actor) {
            if (clip && !actor.findAnimation(clip)) throw new Error('缺少动画 ' + clip);
        }
    }

    private layer(node: Node, tint = '#ffffff') {
        const image = node.getComponent(Sprite)!;
        const box = node.getComponent(UITransform)!;
        return ({ x, y, width, height, angle, opacity }: Shot['room']) => {
            const alpha = Math.round(255 * opacity);
            node.active = alpha > 0;
            if (!node.active) return;
            if (image.color.a !== alpha) image.color = hex(tint, alpha);
            if (box.width !== width || box.height !== height) box.setContentSize(width, height);
            node.setPosition(x, y);
            node.angle = angle;
        };
    }

    private effects(moon: Graphics, stars: Graphics, shot: Shot): void {
        const { x, y, radius, alpha } = shot.glow;
        moon.clear();
        if (alpha > 0) {
            moon.fillColor = hex('#ffe0ee', Math.round(7 * alpha));
            for (let i = 1; i <= 24; i++) {
                moon.circle(x, y, radius * (i / 24) ** 1.3);
                moon.fill();
            }
        }
        stars.clear();
        stars.fillColor = hex('#fff5ea', Math.round(255 * shot.starAlpha));
        for (const { x: u, y: v, radius: r } of shot.stars) {
            if (r < .25) continue;
            stars.moveTo(u, v + r * 1.5);
            stars.lineTo(u + .2 * r, v + .22 * r);
            stars.lineTo(u + r, v);
            stars.lineTo(u + .2 * r, v - .22 * r);
            stars.lineTo(u, v - r * 1.5);
            stars.lineTo(u - .2 * r, v - .22 * r);
            stars.lineTo(u - r, v);
            stars.lineTo(u - .2 * r, v + .22 * r);
            stars.close();
        }
        stars.fill();
    }
}
