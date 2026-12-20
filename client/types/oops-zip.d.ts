// JsonUtil 引用可选的 ZipLoader。借用导表插件已锁定的 JSZip 类型，无需把库打入游戏。
// 当前只加载独立 JSON。将来开启 JsonUtil.zip 时仍需给 Creator 安装运行时 JSZip。
import type Zip = require('../extensions/oops-plugin-excel-to-json/node_modules/jszip');

declare global {
    type JSZip = Zip;
    const JSZip: typeof Zip;
}
