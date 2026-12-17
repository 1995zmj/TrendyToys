'use strict';

const { createHash } = require('node:crypto');

// 该前缀参与生成现有图片的 UUID 和预制体节点的 fileId，工具或目录改名时需保持不变。
function digest(key) {
    return createHash('sha256').update('TrendyToys/island-ui/' + key).digest().subarray(0, 16);
}

function uuid(key) {
    const bytes = digest(key);
    bytes[6] = (bytes[6] & 15) | 0x80;
    bytes[8] = (bytes[8] & 63) | 0x80;
    const hex = bytes.toString('hex');
    return [hex.slice(0,8), hex.slice(8,12), hex.slice(12,16), hex.slice(16,20), hex.slice(20)].join('-');
}

function fileId(page, layer, component) {
    return digest(JSON.stringify([page, layer, component])).toString('base64url');
}

function meta(key, importer, ver, userData = {}) {
    return { ver, importer, imported:true, uuid:uuid(key), files:importer === 'directory' ? [] : ['.json'],
        subMetas:{}, userData };
}

function imageMeta(key, bytes, jpeg) {
    const id = uuid(key);
    const w = jpeg ? jpeg.width : bytes.readUInt32BE(16), h = jpeg ? jpeg.height : bytes.readUInt32BE(20);
    const x = w/2, y = h/2;
    const displayName = key.split('/').pop().slice(0,-4);
    const image = meta(key, 'image', '1.0.27', {
        type:'sprite-frame', fixAlphaTransparencyArtifacts:false, hasAlpha:!jpeg && bytes[25] !== 2, redirect:id+'@6c48a',
    });
    image.files.push(jpeg ? '.jpg' : '.png');
    function sub(code, importer, ver, name, userData) {
        image.subMetas[code] = { ver, importer, uuid:id+'@'+code, displayName, id:code, name,
            userData, imported:true, files:['.json'], subMetas:{} };
    }
    sub('6c48a', 'texture', '1.0.22', 'texture', {
        wrapModeS:'clamp-to-edge', wrapModeT:'clamp-to-edge', imageUuidOrDatabaseUri:id,
        isUuid:true, visible:false, minfilter:'linear', magfilter:'linear', mipfilter:'none', anisotropy:0,
    });
    sub('f9941', 'sprite-frame', '1.0.12', 'spriteFrame', {
        trimType:'none', trimThreshold:1, rotated:false, offsetX:0, offsetY:0, trimX:0, trimY:0,
        width:w, height:h, rawWidth:w, rawHeight:h, borderTop:0, borderBottom:0, borderLeft:0, borderRight:0,
        packable:true, pixelsToUnit:100, pivotX:0.5, pivotY:0.5, meshType:0,
        vertices:{
            rawPosition:[-x,-y,0, x,-y,0, -x,y,0, x,y,0],
            indexes:[0,1,2,2,1,3], uv:[0,h,w,h,0,0,w,0], nuv:[0,0,1,0,0,1,1,1],
            minPos:[-x,-y,0], maxPos:[x,y,0],
        },
        isUuid:true, imageUuidOrDatabaseUri:id+'@6c48a', atlasUuid:'',
    });
    return image;
}

module.exports = { fileId, meta, imageMeta };
