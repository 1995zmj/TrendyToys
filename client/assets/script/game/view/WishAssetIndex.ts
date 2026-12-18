import { _decorator, Asset, Component } from 'cc';

const { ccclass, property } = _decorator;

/** 只供 Creator 构建时收集 game 包外的 Char 依赖。运行时按 WishCatalog 中的 UUID 单独加载。 */
@ccclass('WishAssetIndex')
export class WishAssetIndex extends Component {
    @property([Asset]) entries: Asset[] = [];
}
