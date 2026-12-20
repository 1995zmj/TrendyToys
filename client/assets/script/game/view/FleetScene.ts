import { _decorator, Graphics, Node, sp, Sprite, UITransform } from 'cc';
import { WishTimelineScene } from './WishTimelineScene';
import { hex } from '../ui/UiKit';
import { componentAt, requireNode } from '../ui/ViewNodes';
import { clouds, fleet, projectFleet } from '../FleetTimeline';
import type { TimelineSample } from 'db://timeline-runtime/index';
import { applySpinePose } from 'db://timeline-runtime/index';

const { ccclass } = _decorator;
type Sample = ReturnType<typeof projectFleet>;

/** 破浪远航。所有轨道使用同一帧号，跳转和重播不依赖 Spine 队列或回调。 */
@ccclass('FleetScene')
export class FleetScene extends WishTimelineScene {
    private captain!: sp.Skeleton;
    private funnel!: sp.Skeleton;
    private camera!: Node;
    private light!: Graphics;
    private flash!: Sprite;
    private layers!: { sprite: Sprite; transform: UITransform }[];

    protected bindScene(): void {
        const data = this.player.bind(fleet, sample => this.render(sample));
        this.camera = requireNode(this.node, 'Camera');
        this.captain = componentAt(this.camera, 'Captain', sp.Skeleton);
        this.funnel = componentAt(this.camera, 'Funnel', sp.Skeleton);
        for (const key of [...data.tracks.captain, ...data.tracks.funnel]) {
            if (key.clip && !this.captain.findAnimation(key.clip)) throw new Error('缺少动画 ' + key.clip);
        }
        this.light = requireNode(this.node, 'Light').addComponent(Graphics);
        this.flash = componentAt(this.node, 'Flash', Sprite);
        this.layers = ['Sky', ...clouds.map(([i]) => 'Clouds/Cloud' + i), 'Haze', 'Guns', 'Ship', 'Flyby', 'Mist']
            .map(path => {
                const node = requireNode(this.node, path);
                return { sprite: node.getComponent(Sprite)!, transform: node.getComponent(UITransform)! };
            });
    }

    private render(sample: TimelineSample): void {
        if (!this.w || !this.h) return;
        const shot = projectFleet(sample, this.w, this.h);
        const { scale, x, y } = shot.camera;
        this.camera.setScale(scale, scale, 1);
        this.camera.setPosition(x, y);
        applySpinePose(this.funnel, shot.poses[0]);
        applySpinePose(this.captain, shot.poses[1]);
        this.layers.forEach(({ sprite, transform }, i) => {
            const p = shot.layers[i] ?? shot.mist;
            sprite.node.active = p.opacity > 0;
            if (!sprite.node.active) return;
            if (transform.width !== p.width || transform.height !== p.height) transform.setContentSize(p.width, p.height);
            sprite.node.setPosition(p.x, p.y);
            const alpha = Math.round(255 * p.opacity);
            if (sprite.color.a !== alpha) sprite.color = hex('#ffffff', alpha);
        });
        this.flash.color = hex('#e6fbff', Math.round(255 * shot.flash));
        this.effects(shot.light);
    }

    private effects({ x, y, scale, glow, spray, alpha, radius, cycle }: Sample['light']): void {
        const g = this.light;
        g.clear();
        if (glow > 0) {
            g.fillColor = hex('#a6f3ff', Math.round(34 * glow));
            for (let i = 1; i <= 6; i++) {
                g.circle(x, y, scale * (12 + i * 12) * glow);
                g.fill();
            }
            g.lineWidth = 1.8;
            g.strokeColor = hex('#ebffff', Math.min(255, Math.round(214 * glow)));
            for (let i = 0; i < 28; i++) {
                const a = i * 2.4, r = ((cycle * 6 + i * .37) % 1) * 330;
                const dx = Math.cos(a) * scale, dy = Math.sin(a) * scale;
                const length = 5 + 100 * spray;
                g.moveTo(x + dx * r, y + dy * r);
                g.lineTo(x + dx * (r + 9) + length * .57, y + dy * (r + 9) + length * .82);
            }
            g.stroke();
        }
        g.fillColor = hex('#ffffff', Math.round(255 * alpha));
        for (let i = 0; i < 34; i++) {
            const p = (cycle * (1 + i % 2) + i * .618) % 1;
            const u = ((i * .381 + p * .25) % 1 - .5) * this.w;
            const v = (p - .5) * this.h;
            const r = (1.3 + i % 5) * Math.sin(p * Math.PI) ** 4 * radius;
            g.moveTo(u - r, v);
            g.lineTo(u, v + r * .39);
            g.lineTo(u + r, v);
            g.lineTo(u, v - r * .39);
            g.close();
        }
        g.fill();
    }
}
