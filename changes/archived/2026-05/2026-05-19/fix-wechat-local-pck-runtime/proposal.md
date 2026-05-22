---
name: fix-wechat-local-pck-runtime
status: archived
created: 2026-05-19T00:00:00.000Z
affects:
  - tests
  - docs
flags:
  - multi_file_change
---

## 背景

用户在微信开发者工具手动打开 `build/wechatgame` 后仍看到：

- `无法读取 godot/index.pck 文件或文件夹不在白名单中`
- `[JsBradge WeChat adapter] wx.readFile failed: godot/index.pck`
- `Godot start failed Error: Failed loading file 'godot/index.pck'`

根因是当前最后一次回归执行 `test:wechat-devtools-open` 时会重新生成本地 `.pck` 包，留下 `__jsbradgeRemoteGodotAssets = {}` 的手动验收状态。微信小游戏不应依赖包内 `.pck` 被 `wx.getFileSystemManager().readFile` 读取；`.pck` 应作为远程资源通过 nginx/CDN 下载。

## 项目上下文

**项目文档：**
- 项目概览: [docs/project/overview.md](../../../../../docs/project/overview.md)
- 架构说明: [docs/project/architecture.md](../../../../../docs/project/architecture.md)
- 模块地图: [docs/project/module-map.md](../../../../../docs/project/module-map.md)
- 商业化计划: [docs/project/wechat-js-bridge-plan.md](../../../../../docs/project/wechat-js-bridge-plan.md)

**关联模块技能：**
- [SKILL.md](../../../../../SKILL.md)
- [tests/SKILL.md](../../../../../tests/SKILL.md)

## 目标

- 让 DevTools open/manual 验收默认使用远程 `.pck` 包，而不是留下会触发 `.pck` 本地读取失败的 standalone runtime 包。
- 在自动化中断言 remote `.pck` 包结构：`godot/index.pck` 不在小游戏包内，manifest 和 `game.js` 都包含远程 URL。
- 重新生成当前 `build/wechatgame` 为可手动打开的远程 `.pck` 状态，并发布资源到 `E:\work\hotupdate`。

## 范围

**涉及：**
- `package.json`
- `tests/run-wechat-devtools-open.cjs`
- `tests/validate-wechat-minigame-package.cjs`
- `README.md`
- `SKILL.md`
- `tests/SKILL.md`

**不涉及：**
- 微信合法域名、HTTPS、上传审核和真机运行。
- 远程 `.wasm` 主链路；`.wasm` 仍默认保留包内。

## 验收标准

- [ ] `npm run test:wechat-devtools-open` 留下的包必须是远程 `.pck` 包。
- [ ] 当前 `build/wechatgame/game.js` 中 `__jsbradgeRemoteGodotAssets` 必须包含 `godot/index.pck` 的 nginx URL。
- [ ] 当前 `build/wechatgame/godot/index.pck` 必须不存在，避免 DevTools 继续尝试上传/读取 `.pck`。
- [ ] 外部远程资源 DevTools runtime smoke 必须通过，日志包含 `godot-started` 且 0 fatal。
