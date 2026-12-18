import { query, sceneId, clips } from './scene.js';
const name = 'cutscene_' + sceneId;

async function read(url, format) {
    const response = await fetch(url);
    if (!response.ok) throw new Error(`无法加载 ${url} (${response.status})`);
    return response[format]();
}

function createProgram(gl) {
    const program = gl.createProgram();
    function attach(type, source) {
        const shader = gl.createShader(type);
        gl.shaderSource(shader, source);
        gl.compileShader(shader);
        if (!gl.getShaderParameter(shader, gl.COMPILE_STATUS)) throw new Error(gl.getShaderInfoLog(shader));
        gl.attachShader(program, shader);
        gl.deleteShader(shader);
    }
    attach(gl.VERTEX_SHADER, `
        attribute vec2 position, uv;
        attribute vec4 color;
        uniform vec2 screen;
        uniform vec3 camera;
        varying vec2 texCoord;
        varying vec4 tint;
        void main() {
            gl_Position = vec4((position * camera.z + camera.xy) * 2.0 / screen, 0.0, 1.0);
            texCoord = uv;
            tint = color;
        }`);
    attach(gl.FRAGMENT_SHADER, `
        precision highp float;
        uniform sampler2D page;
        varying vec2 texCoord;
        varying vec4 tint;
        void main() { gl_FragColor = texture2D(page, texCoord) * tint; }`);
    gl.linkProgram(program);
    if (!gl.getProgramParameter(program, gl.LINK_STATUS)) throw new Error(gl.getProgramInfoLog(program));
    gl.useProgram(program);
    return program;
}

async function texture(gl, page) {
    const image = await createImageBitmap(await read('/art/' + page + query, 'blob'), { premultiplyAlpha: 'none' });
    const result = gl.createTexture();
    gl.bindTexture(gl.TEXTURE_2D, result);
    gl.texImage2D(gl.TEXTURE_2D, 0, gl.RGBA, gl.RGBA, gl.UNSIGNED_BYTE, image);
    image.close();
    gl.texParameteri(gl.TEXTURE_2D, gl.TEXTURE_MIN_FILTER, gl.LINEAR);
    gl.texParameteri(gl.TEXTURE_2D, gl.TEXTURE_WRAP_S, gl.CLAMP_TO_EDGE);
    gl.texParameteri(gl.TEXTURE_2D, gl.TEXTURE_WRAP_T, gl.CLAMP_TO_EDGE);
    return [page, result];
}

export async function loadSpine() {
    const canvas = document.createElement('canvas');
    const gl = canvas.getContext('webgl', { depth: false, antialias: false, preserveDrawingBuffer: true });
    if (!gl) throw new Error('Spine 预览需要 WebGL');
    const program = createProgram(gl);
    const screen = gl.getUniformLocation(program, 'screen');
    const camera = gl.getUniformLocation(program, 'camera');
    gl.bindBuffer(gl.ARRAY_BUFFER, gl.createBuffer());
    gl.bindBuffer(gl.ELEMENT_ARRAY_BUFFER, gl.createBuffer());
    // Creator 4.2 的单色顶点为 xyz、uv 和 RGBA8，直接上传 WASM 输出。
    const stride = 24;
    for (const [attr, count, offset] of [['position', 2, 0], ['uv', 2, 12], ['color', 4, 20]]) {
        const loc = gl.getAttribLocation(program, attr);
        gl.enableVertexAttribArray(loc);
        gl.vertexAttribPointer(loc, count, attr === 'color' ? gl.UNSIGNED_BYTE : gl.FLOAT, true, stride, offset);
    }
    // 图集使用直通 Alpha，输出预乘颜色供 Canvas2D 继续合成。
    gl.disable(gl.DITHER);
    gl.enable(gl.BLEND);
    gl.blendFuncSeparate(gl.SRC_ALPHA, gl.ONE_MINUS_SRC_ALPHA, gl.ONE, gl.ONE_MINUS_SRC_ALPHA);

    const [{ default: factory }, wasmBinary, atlas, binary] = await Promise.all([
        import('/engine/spine.wasm.js'), read('/engine/spine.wasm', 'arrayBuffer'),
        read('/art/' + name + '.atlas' + query, 'text'), read('/art/' + name + '.skel' + query, 'arrayBuffer'),
    ]);
    const pages = atlas.trim().split(/\r?\n\r?\n/).map(page => page.split(/\r?\n/, 1)[0]);
    const [runtime, entries] = await Promise.all([
        factory({ wasmBinary }), Promise.all(pages.map(page => texture(gl, page))),
    ]);
    const textures = new Map(entries);
    const util = runtime.SpineWasmUtil;
    util.spineWasmInit();
    const address = util.createStoreMemory(binary.byteLength);
    runtime.HEAPU8.set(new Uint8Array(binary), address);
    const data = util.createSpineSkeletonDataWithBinary(binary.byteLength, atlas, pages, pages);
    util.freeStoreMemory();
    if (!data) throw new Error('无法读取骨骼 ' + name);
    util.registerSpineSkeletonDataWithUUID(data, name);
    const layers = Array.from({ length: Object.keys(clips).length }, () => {
        const instance = new runtime.SkeletonInstance();
        const skeleton = instance.initSkeleton(data);
        instance.setPremultipliedAlpha(false);
        return { instance, skeleton, state: instance.getAnimationState() };
    });

    function draw(width, height, { x, y, scale }, poses) {
        if (canvas.width !== width) canvas.width = width;
        if (canvas.height !== height) canvas.height = height;
        gl.viewport(0, 0, width, height);
        gl.clear(gl.COLOR_BUFFER_BIT);
        gl.uniform2f(screen, width, height);
        gl.uniform3f(camera, x, y, scale);
        poses.forEach((pose, i) => {
            if (!pose) return;
            // 每次从初始姿势定位，倒放、跳帧和切换片段都不继承前一帧的状态。
            const { instance, skeleton, state } = layers[i];
            state.clearTracks();
            skeleton.time = 0;
            skeleton.setToSetupPose();
            if (!instance.setAnimation(0, pose.clip, false)) throw new Error('找不到动作 ' + pose.clip);
            instance.updateAnimation(pose.time);
            const mesh = instance.updateRenderData();
            if (!mesh.iCount) return;
            // 两个实例共用 WASM 网格缓冲，须在求下一层之前提交本层的全部批次。
            const heap = runtime.HEAPU8;
            gl.bufferData(gl.ARRAY_BUFFER, heap.subarray(mesh.vPtr, mesh.vPtr + mesh.vCount * stride), gl.STREAM_DRAW);
            gl.bufferData(gl.ELEMENT_ARRAY_BUFFER, heap.subarray(mesh.iPtr, mesh.iPtr + mesh.iCount * 2), gl.STREAM_DRAW);
            const batches = mesh.getData(), ids = mesh.getTextures();
            let offset = 0;
            for (let j = 0; j < batches.size(); j += 5) {
                const count = batches.get(j + 3);
                gl.bindTexture(gl.TEXTURE_2D, textures.get(ids.get(j / 5)));
                gl.drawElements(gl.TRIANGLES, count, gl.UNSIGNED_SHORT, offset);
                offset += count * 2;
            }
        });
    }

    function dispose() {
        if (!layers.length) return;
        for (const { instance } of layers) instance.destroy();
        layers.length = 0;
        util.destroySpineSkeletonDataWithUUID(name);
        util.spineWasmDestroy();
        gl.getExtension('WEBGL_lose_context')?.loseContext();
    }
    return { canvas, draw, dispose };
}
