import { Prefab } from 'cc';
import { PromptResType } from 'db://oops-framework/core/gui/GuiEnum';
import { oops } from 'db://oops-framework/core/Oops';

/** Oops 发布版同步读取提示预制体。资源不可用时，调用页可在请求仍有效时改用弹窗。 */
export async function showToast(text: string, shouldShow: () => boolean): Promise<boolean> {
    if (!oops.gui || oops.res?.defaultBundleName !== 'game' || !shouldShow()) return false;
    try {
        const path = PromptResType.Toast;
        const bundle = oops.res.getBundle('game');
        if (!bundle?.getInfoWithPath(path, Prefab)) return false;
        const prefab = oops.res.get(path, Prefab, 'game') ?? await oops.res.load('game', path, Prefab);
        if (!prefab?.isValid || oops.res.defaultBundleName !== 'game' || oops.res.getBundle('game') !== bundle) return false;
        if (!shouldShow()) return false;
        oops.gui.toast(text);
        return true;
    } catch (error) {
        console.warn('[Toast] 显示提示失败', error);
        return false;
    }
}
