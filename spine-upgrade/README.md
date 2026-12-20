# Spine 4.1 转 4.2

## 添加角色

1. 在 `spine-upgrade` 下创建 `source-4.1/<角色编号>/`，放入 4.1 原件。该目录仅保存在本地，Git 会忽略它。每个角色需要同名的 `.skel`、`.atlas` 和图集引用的所有 PNG，图片与图集放在同一目录。
2. 双击 [convert-spine-4.2.bat](convert-spine-4.2.bat)，或在仓库根目录运行 `node spine-upgrade`。只需 Node.js 18 或以上版本。
3. 在 Creator 中检查 [客户端成品](../client/assets/bundle/Char)。首次导入新角色后，随资源一起保留 Creator 生成的 `.meta` 文件。

工具递归处理输入目录，保留子目录结构。祈愿立绘使用 `char` 加四位角色编号和两位皮肤编号，具体见[皮肤配置说明](../client/docs/皮肤祈愿与图鉴.md)。以角色 0042 的皮肤 01 为例。

```text
spine-upgrade/source-4.1/char004201/      4.1 原件
client/assets/bundle/Char/char004201/    4.2 成品
```

工具重写二进制骨骼数据，省略编辑器专用信息，原样复制图集和贴图。相同的成品会跳过，已有文件内容不同时会停止，避免覆盖手动修改。更新已有角色时，可以先输出到单独的预览目录，确认后替换成品，保留原有 `.meta`。

```powershell
node spine-upgrade spine-upgrade/source-4.1/char004201 dist/preview/char004201
```

## 验证

使用 Node.js 24 在仓库根目录运行 `node --test spine-upgrade/conversion.test.js`。测试复用[客户端图鉴读取逻辑](../client/tools/wish-roster.js)，从已导出的[角色表](../client/assets/bundle/game/config/game/WishRole.json)、[皮肤表](../client/assets/bundle/game/config/game/WishSkin.json)和[场景表](../client/assets/bundle/game/config/game/WishScene.json)取得启用的立绘和过场配置，检查骨骼版本、图集关联和引擎设置。测试不会重新导表。

将 `COCOS_ENGINE` 设为 Creator 3.8.8 的 `resources/resources/3d/engine` 目录后，内置 4.2 WASM 运行库会逐一检查全部动画。本地有 `source-4.1/000396/` 原件时，还会执行旧样本的转换并核对历史成品的 SHA-256。

已验证 000396 的 Spine 4.1.11 导出。其他角色仍需检查动作、表情和网格。客户端使用 Spine 4.2，切换运行库后的首次发布需要重新构建主包。转换工具不会修改引擎设置或发布资源。
