# Spine 4.1 转 4.2

## 添加角色

1. 在 `spine-upgrade` 下创建 `source-4.1/<角色编号>/`，放入 4.1 原件。该目录仅保存在本地，Git 会忽略它。每个角色需要同名的 `.skel`、`.atlas` 和图集引用的所有 PNG，图片与图集放在同一目录。
2. 双击 [convert-spine-4.2.bat](convert-spine-4.2.bat)，或在仓库根目录运行 `node spine-upgrade`。只需 Node.js 18 或以上版本。
3. 在 Creator 中检查 [客户端成品](../client/assets/bundle/Char)。首次导入新角色后，随资源一起保留 Creator 生成的 `.meta` 文件。

工具递归处理输入目录，保留子目录结构。以 000396 为例，文件位置如下。

```text
spine-upgrade/source-4.1/000396/      4.1 原件
client/assets/bundle/Char/000396/    4.2 成品
```

工具重写二进制骨骼数据，省略编辑器专用信息，原样复制图集和贴图。相同的成品会跳过，已有文件内容不同时会停止，避免覆盖手动修改。更新已有角色时，可以先输出到单独的预览目录，确认后替换成品，保留原有 `.meta`。

```powershell
node spine-upgrade spine-upgrade/source-4.1/000396 dist/preview/000396
```

## 验证

在仓库根目录运行 `node --test spine-upgrade/conversion.test.js`。测试会检查客户端成品和引擎配置。本地存在 `source-4.1/000396/` 时，还会执行转换并核对成品。设置 `COCOS_ENGINE` 为 Creator 3.8.8 的 `resources/resources/3d/engine` 目录后，即使没有原件，也能用内置 4.2 WASM 运行库检查客户端的 28 个动画。

已验证 000396 的 Spine 4.1.11 导出。其他角色仍需检查动作、表情和网格。客户端使用 Spine 4.2，切换运行库后的首次发布需要重新构建主包。转换工具不会修改引擎设置或发布资源。
