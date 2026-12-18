// 编辑器、预览与素材请求使用同一个场景，切换时重新加载整页。
const requested = new URLSearchParams(location.search).get('scene') ?? 'char001004';
export const query = '?scene=' + encodeURIComponent(requested);
export const { sceneId, sampleScene, validateTimeline, keyIndex, valuesAt, timelineFrame, clips, limits, clouds = [] } =
    await import('/timeline.js' + query).catch(error => {
        console.warn(error);
        return {};
    });
