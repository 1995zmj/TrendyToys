import {
    Color,
    Graphics,
    Label,
    Layers,
    Node,
    UITransform,
} from 'cc';

export type Vec2Like = { x: number; y: number };

export function hex(value: string, alpha = 255): Color {
    const c = new Color();
    Color.fromHEX(c, value);
    c.a = alpha;
    return c;
}

export function makeNode(name: string, parent: Node | null, w = 0, h = 0): Node {
    const node = new Node(name);
    node.layer = Layers.Enum.UI_2D;
    if (parent) {
        node.parent = parent;
    }
    const transform = node.addComponent(UITransform);
    transform.setContentSize(w, h);
    transform.setAnchorPoint(0.5, 0.5);
    return node;
}

export function makeLabel(
    parent: Node,
    text: string,
    fontSize: number,
    color: Color,
    position: Vec2Like = { x: 0, y: 0 },
    bold = true
): Label {
    const node = makeNode(`label-${text.slice(0, 8)}`, parent, 0, 0);
    node.setPosition(position.x, position.y, 0);
    const label = node.addComponent(Label);
    label.string = text;
    label.fontSize = fontSize;
    label.lineHeight = Math.round(fontSize * 1.2);
    label.color = color;
    label.horizontalAlign = Label.HorizontalAlign.CENTER;
    label.verticalAlign = Label.VerticalAlign.CENTER;
    label.overflow = Label.Overflow.NONE;
    label.enableWrapText = false;
    label.isBold = bold;
    return label;
}

export function drawRounded(
    g: Graphics,
    x: number,
    y: number,
    w: number,
    h: number,
    radius: number,
    fill: Color,
    stroke?: Color,
    lineWidth = 0
): void {
    g.fillColor = fill;
    g.roundRect(x, y, w, h, radius);
    g.fill();
    if (stroke && lineWidth > 0) {
        g.strokeColor = stroke;
        g.lineWidth = lineWidth;
        g.roundRect(x, y, w, h, radius);
        g.stroke();
    }
}
