import {
    _decorator, Color, Component, Graphics, JsonAsset, Label, Node, Rect, Size,
    Sprite, SpriteFrame, Texture2D, UITransform, view,
} from 'cc';

const { ccclass, property } = _decorator;
type Page = 'login' | 'home';

// 预览包只依赖 cc，整套资源可以独立导入。
function makeNode(name: string, parent: Node, w: number, h: number): Node {
    const node = new Node(name);
    node.layer = parent.layer;
    node.parent = parent;
    node.addComponent(UITransform).setContentSize(w, h);
    return node;
}

function hex(value: string, alpha = 255): Color {
    const color = new Color();
    Color.fromHEX(color, value);
    color.a = alpha;
    return color;
}

interface Layer {
    id: string;
    x: number;
    y: number;
    w: number;
    h: number;
    fill?: string;
    radius?: number;
    stitch?: string;
    icon?: string;
    text?: string;
    font?: number;
    color?: string;
    action?: 'home' | 'check';
    hidden?: boolean;
    children?: Layer[];
}

interface Layout {
    width: number;
    height: number;
    icons: string[];
    login: Layer[];
    home: Layer[];
}

/** 独立预览场景。登录仅切页，预览不读写玩家数据。 */
@ccclass('IslandPreview')
export class IslandPreview extends Component {
    @property(JsonAsset) layoutAsset!: JsonAsset;
    @property(Texture2D) login!: Texture2D;
    @property(Texture2D) home!: Texture2D;
    @property(Texture2D) icons!: Texture2D;
    @property startAtHome = false;

    private layout!: Layout;
    private root!: Node;
    private frames = new Map<string, SpriteFrame>();

    protected start(): void {
        this.layout = this.layoutAsset.json as Layout;
        this.root = makeNode('island', this.node, this.layout.width, this.layout.height);
        this.fit();
        view.on('canvas-resize', this.fit, this);
        this.show(this.startAtHome ? 'home' : 'login');
    }

    protected onDestroy(): void {
        view.off('canvas-resize', this.fit, this);
        this.frames.forEach(frame => frame.destroy());
    }

    private fit(): void {
        const size = view.getVisibleSize();
        const scale = Math.min(size.width / this.layout.width, size.height / this.layout.height);
        this.root.setScale(scale, scale, 1);
    }

    private show(page: Page): void {
        this.root.destroyAllChildren();
        const { width, height } = this.layout;
        this.picture(makeNode('background', this.root, width, height), page, this[page]);
        this.layout[page].forEach(layer => this.render(layer, this.root, width, height));
    }

    private picture(node: Node, name: string, texture: Texture2D, rect?: Rect): void {
        let frame = this.frames.get(name);
        if (!frame) {
            frame = new SpriteFrame();
            if (rect) frame.reset({ texture, rect, originalSize: new Size(rect.width, rect.height) });
            else frame.texture = texture;
            frame.packable = false;
            this.frames.set(name, frame);
        }
        const sprite = node.addComponent(Sprite);
        sprite.sizeMode = Sprite.SizeMode.CUSTOM;
        sprite.spriteFrame = frame;
    }

    private render(d: Layer, parent: Node, width: number, height: number): void {
        if (d.hidden) return;
        const node = makeNode(d.id, parent, d.w, d.h);
        // JSON 坐标以父层左上角为原点，Cocos 节点以中心为锚点。
        node.setPosition(d.x + (d.w - width) / 2, (height - d.h) / 2 - d.y);
        if (d.fill) {
            const g = node.addComponent(Graphics);
            const radius = Math.min(d.radius ?? 0, d.w / 2, d.h / 2);
            g.fillColor = hex('#572505', 55);
            g.roundRect(-d.w/2, -d.h/2-5, d.w, d.h, radius);
            g.fill();
            g.fillColor = hex(d.fill);
            g.roundRect(-d.w/2, -d.h/2, d.w, d.h, radius);
            g.fill();
            if (d.stitch && Math.min(d.w,d.h) > 16) {
                g.strokeColor = hex(d.stitch);
                g.lineWidth = 2;
                g.roundRect(8-d.w/2, 8-d.h/2, d.w-16, d.h-16, Math.max(0,radius-8));
                g.stroke();
            }
        }
        if (d.icon) {
            const i = this.layout.icons.indexOf(d.icon);
            if (i < 0) throw new Error('未知图标 ' + d.icon);
            const w = this.icons.width / 4, h = this.icons.height / 3;
            const rect = new Rect((i%4)*w, Math.floor(i/4)*h, w, h);
            this.picture(makeNode('icon', node, d.w, d.h), 'icon:' + d.icon, this.icons, rect);
        }
        if (d.text !== undefined) {
            const label = makeNode('label', node, d.w, d.h).addComponent(Label);
            label.string = d.text;
            label.fontSize = d.font ?? 24;
            label.lineHeight = Math.round(label.fontSize * 1.2);
            label.color = hex(d.color ?? '#263c36');
            label.horizontalAlign = Label.HorizontalAlign.CENTER;
            label.verticalAlign = Label.VerticalAlign.CENTER;
            label.overflow = Label.Overflow.NONE;
            label.enableWrapText = false;
            label.isBold = true;
            if (d.action === 'check') {
                let checked = false;
                node.on(Node.EventType.TOUCH_END, () => {
                    checked = !checked;
                    label.string = checked ? '✓' : d.text!;
                });
            }
        }
        if (d.action === 'home') node.on(Node.EventType.TOUCH_END, () => this.show('home'));
        d.children?.forEach(child => this.render(child, node, d.w, d.h));
    }
}
