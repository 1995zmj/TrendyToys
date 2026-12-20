import type { Component, Node } from 'cc';

/** 相对指定根节点查找，允许不同面板和列表项中存在同名子节点。 */
export function requireNode(root: Node, path: string): Node {
    const child = path.includes('/') ? root.getChildByPath(path) : root.getChildByName(path);
    if (!child) throw new Error(`页面节点缺失 ${root.name}/${path}`);
    return child;
}

/** 必需组件缺失时，指出预制体中的节点路径和组件类型。 */
export function componentAt<T extends Component>(root: Node, path: string, type: new () => T): T {
    const component = requireNode(root, path).getComponent(type);
    if (!component) throw new Error(`页面组件缺失 ${root.name}/${path} (${type.name})`);
    return component;
}
