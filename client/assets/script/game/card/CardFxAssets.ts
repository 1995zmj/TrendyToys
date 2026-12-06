import { EffectAsset, Material } from 'cc';
import { oops } from '../../../../extensions/oops-plugin-framework/assets/core/Oops';

/**
 * 卡片特效材质资源。
 *
 * effect 放在 game bundle 的 effect/ 下；热更切换默认包后，
 * oops.res.load 会从 game 包里取。加载失败时调用方降级到无 Shader 模式。
 */
class CardFxAssets {
    private _holoEffect: EffectAsset | null = null;
    private _additiveEffect: EffectAsset | null = null;
    private _additiveMaterial: Material | null = null;
    private _loading: Promise<void> | null = null;

    get holoReady(): boolean {
        return !!this._holoEffect;
    }

    get additiveReady(): boolean {
        return !!this._additiveEffect;
    }

    load(): Promise<void> {
        if (this._loading) {
            return this._loading;
        }
        this._loading = (async () => {
            const [holo, additive] = await Promise.all([
                oops.res.load<EffectAsset>('effect/card-holo', EffectAsset),
                oops.res.load<EffectAsset>('effect/card-additive', EffectAsset),
            ]);
            this._holoEffect = holo || null;
            this._additiveEffect = additive || null;
            if (!this._holoEffect) {
                console.warn('[CardFx] card-holo.effect 未加载，使用简单模式');
            }
            if (!this._additiveEffect) {
                console.warn('[CardFx] card-additive.effect 未加载，光效使用普通混合');
            }
        })().catch((err) => {
            console.warn('[CardFx] 特效材质加载失败', err);
        });
        return this._loading;
    }

    createHoloMaterial(): Material | null {
        if (!this._holoEffect) {
            return null;
        }
        try {
            const mat = new Material();
            mat.initialize({ effectAsset: this._holoEffect, technique: 0 });
            return mat;
        } catch (err) {
            console.error('[CardFx] 全息材质初始化失败', err);
            return null;
        }
    }

    createAdditiveMaterial(): Material | null {
        // 加法材质没有每张卡的 uniform，全部卡共享一个实例。
        if (this._additiveMaterial) {
            return this._additiveMaterial;
        }
        if (!this._additiveEffect) {
            return null;
        }
        try {
            const mat = new Material();
            mat.initialize({
                effectAsset: this._additiveEffect,
                technique: 0,
                defines: { USE_TEXTURE: true },
            });
            this._additiveMaterial = mat;
            return mat;
        } catch (err) {
            console.error('[CardFx] 加法材质初始化失败', err);
            return null;
        }
    }
}

export const cardFxAssets = new CardFxAssets();
