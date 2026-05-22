---
name: package-wechat-minigame-from-web-export
status: archived
created: 2026-05-19T00:00:00.000Z
affects:
  - tools
  - wechat-host
  - tests
  - package.json
  - docs/project
flags:
  - cross_module
  - multi_file_change
  - public_api_change
---

# 微信小游戏包结构生成

## 背景

`godot-js-bridge-demo` 已经可以真实导出 Godot Web/WASM 产物。下一步需要把这些产物整理成微信小游戏开发者工具可打开的包结构，并补充微信运行时 adapter，固定 `game.js`、`game.json`、`project.config.json`、WASM/PCK 资源布局和启动入口。

这一步仍然不是微信真机验收：Godot 官方 Web runtime 依赖浏览器/DOM/WebGL 语义，微信小游戏运行仍需要开发者工具实跑和后续 template 兼容层调优。本 change 的目标是把“可导出 Web”推进到“可生成微信小游戏工程包，并有静态合同验证”。

## 目标

- 从 `godot-js-bridge-demo/build/web` 生成 `build/wechatgame`。
- 生成微信小游戏根文件：`game.js`、`game.json`、`project.config.json`。
- 复制 Godot Web 产物到 `godot/` 子目录，不复制 `index.html`。
- 注入 `adapter/wechat-godot-adapter.js`，提供 `window/document/fetch/requestAnimationFrame/canvas` 等最小兼容入口。
- 新增自动化验证脚本，检查包结构、资源存在、JSON 有效、JS 可解析和边界说明。

## 范围

**涉及：**

- `tools/package-wechat-minigame/`
- `wechat-host/wechat-godot-adapter.js`
- `tests/validate-wechat-minigame-package.cjs`
- `package.json`
- README 和项目测试/模块文档

**不涉及：**

- 微信开发者工具自动化启动。
- 真机性能、首包体积、分包/CDN 策略。
- Godot Web runtime 的完整微信 WebGL/Audio/Input 兼容补丁。

## 验收标准

- [ ] `npm run package:wechat-minigame` 能生成 `godot-js-bridge-demo/build/wechatgame`。
- [ ] `npm run test:wechat-minigame-package` 能验证微信小游戏包结构。
- [ ] 包内包含 `game.js`、`game.json`、`project.config.json`、`adapter/wechat-godot-adapter.js`、`godot/index.js`、`godot/index.wasm`、`godot/index.pck`。
- [ ] 包内不包含浏览器入口 `index.html`。
- [ ] 文档明确下一步仍需微信开发者工具运行验证。
