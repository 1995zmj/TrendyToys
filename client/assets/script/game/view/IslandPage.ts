import { _decorator, Button, isValid, Label, Node, Prefab, sys, UITransform, view } from 'cc';
import { GameComponent } from 'db://oops-framework/module/common/GameComponent';
import { PromptResType } from 'db://oops-framework/core/gui/GuiEnum';
import { oops } from 'db://oops-framework/core/Oops';
import { bindButton } from '../ui/GameButton';

const { ccclass } = _decorator;

/** 正式页面按安全区等比缩放，背景单独铺满屏幕。 */
@ccclass('IslandPage')
export class IslandPage extends GameComponent {
    protected onEnable(): void {
        this.fit();
        view.on('canvas-resize', this.fit, this);
    }

    protected onDisable(): void {
        view.off('canvas-resize', this.fit, this);
    }

    protected fit(): void {
        const { width, height } = view.getVisibleSize();
        const design = this.node.getComponent(UITransform)!;
        const safe = sys.getSafeAreaRect();
        const valid = safe.width > 0 && safe.height > 0 &&
            safe.xMax <= width + 1 && safe.yMax <= height + 1;
        const scale = Math.min((valid ? safe.width : width) / design.width,
            (valid ? safe.height : height) / design.height);
        if (scale <= 0) return;
        const x = valid ? safe.center.x - width / 2 : 0;
        const y = valid ? safe.center.y - height / 2 : 0;
        this.node.setPosition(x, y);
        this.node.setScale(scale, scale, 1);
        const background = this.part('Background');
        const art = background.getComponent(UITransform)!;
        const cover = Math.max(width / art.width, height / art.height) / scale;
        background.setScale(cover, cover, 1);
        background.setPosition(-x / scale, -y / scale);
    }

    /** Oops 发布版同步读取提示预制体。旧资源包缺少该可选资源时由调用页提供替代提示。 */
    protected async message(text: string, shouldShow?: () => boolean): Promise<boolean> {
        if (!oops.gui || oops.res?.defaultBundleName !== 'game') return false;
        try {
            const bundle = oops.res.getBundle('game');
            const path = PromptResType.Toast;
            if (!bundle?.getInfoWithPath(path, Prefab)) return false;
            const prefab = bundle.get(path, Prefab) ?? await oops.res.load('game', path, Prefab);
            if (!prefab || !isValid(this, true) || !this.node.activeInHierarchy) return false;
            if (oops.res.defaultBundleName !== 'game' || oops.res.getBundle('game') !== bundle) return false;
            if (shouldShow && !shouldShow()) return false;
            oops.gui.toast(text);
            return true;
        } catch (error) {
            console.warn('[IslandPage] 显示提示失败', error);
            return false;
        }
    }

    protected part(path: string): Node {
        const child = this.node.getChildByPath(path);
        if (!child) throw new Error(`页面节点缺失 ${this.node.name}/${path}`);
        return child;
    }

    protected label(path: string): Label {
        const label = this.part(path).getComponent(Label);
        if (!label) throw new Error(`页面文字缺失 ${this.node.name}/${path}`);
        return label;
    }

    protected button(path: string, click: () => void): Button {
        return bindButton(this.part(path), click, this);
    }
}
