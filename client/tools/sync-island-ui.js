const { syncClient } = require('../../ui-design/ui-export/export-to-cocos');

for (const name of syncClient()) console.log('已更新 ' + name);
console.log('Cocos 海岛预览资源已同步');
