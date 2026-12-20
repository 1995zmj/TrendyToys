import type { TableWishRole } from '../../config/TableWishRole';
import type { TableWishSkin } from '../../config/TableWishSkin';
import type { TableWishScene } from '../../config/TableWishScene';
import type { WishCharacter, WishSkin } from '../WishState';

// Oops 以主键作为 JSON 的键。直接复用生成类的字段类型，不在运行时复制整张表。
type Rows<T> = Record<string, Omit<T, 'id' | 'init'>>;
const timelines = new Set(['char001004', 'char000708']);

function checkId(id: string, enabled: number): void {
    if (!/^char\d{6}$/.test(id)) throw Error('资源编号无效 ' + id);
    if (enabled !== 0 && enabled !== 1) throw Error('启用值须为 0 或 1 ' + id);
}

function requireText(id: string, ...values: string[]): void {
    if (values.some(value => typeof value !== 'string' || !value.trim())) throw Error('配表缺少必要文本 ' + id);
}

/** 导表校验和游戏共用。按 Excel 行序生成图鉴，保留两位皮肤编号和未入池的展示项。 */
export function buildRoster(roles: Rows<TableWishRole>, skins: Rows<TableWishSkin>,
    scenes: Rows<TableWishScene>): WishCharacter[] {
    const characters = new Map<string, WishCharacter>();
    for (const [id, { name, title, story }] of Object.entries(roles)) {
        if (!/^char\d{4}$/.test(id)) throw Error('角色编号无效 ' + id);
        requireText(id, name, title, story);
        characters.set(id, { id, name, title, story, skins: [], avatar: '' });
    }
    for (const [id, scene] of Object.entries(scenes)) {
        checkId(id, scene.enabled);
        if (!skins[id]) throw Error('场景未关联皮肤 ' + id);
    }
    for (const [id, row] of Object.entries(skins)) {
        checkId(id, row.enabled);
        const role = characters.get(id.slice(0, -2));
        if (!role) throw Error('皮肤未关联角色 ' + id);
        if (!row.enabled) continue;
        const { name, color, stars, skin, idle, motion, faceX, faceY, width, height, centerX, centerY } = row;
        requireText(id, name, skin, idle, color);
        if (motion != null) requireText(id, motion);
        if (!Number.isInteger(stars) || stars < 1 || stars > 5) throw Error('皮肤星级无效 ' + id);
        if (![width, height, centerX, centerY].every(Number.isFinite) || width <= 0 || height <= 0) {
            throw Error('立绘显示范围无效 ' + id);
        }
        const item: WishSkin = {
            id: id.slice(-2), name, color, stars, avatar: id + '/avatar.png', skeleton: id + '/' + id + '.skel',
            skin, idle, ...(motion && { motion }), face: { x: faceX, y: faceY }, bounds: { width, height, centerX, centerY },
        };
        const scene = scenes[id];
        if (scene?.enabled) {
            const { clip, cx, cy, height, background, zoom } = scene;
            requireText(id, clip);
            item.scene = 'cutscene_' + id;
            if (clip === 'timeline') {
                if (!timelines.has(id)) throw Error('尚未配置时间轴 ' + id);
            } else {
                if (![cx, cy, height].every(Number.isFinite) || height <= 0) throw Error('场景取景无效 ' + id);
                if (!Number.isFinite(zoom) || zoom < 1) throw Error('场景背景倍率须不小于 1 ' + id);
                if (background && !/^[^/\\:]+\.png$/i.test(background)) throw Error('场景背景文件名无效 ' + id);
                item.preview = { clip, background: background || '', cx, cy, height, zoom };
            }
        }
        if (!role.skins.length) role.avatar = item.avatar;
        role.skins.push(item);
    }
    const roster = Array.from(characters.values()).filter(role => role.skins.length);
    if (!roster.length) throw Error('请至少启用一套皮肤');
    return roster;
}
